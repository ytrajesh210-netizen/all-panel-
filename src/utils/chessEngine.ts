export type PieceColor = 'w' | 'b';
export type PieceType = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K';
export type ChessDifficulty = 'medium' | 'hard' | 'master';

export interface ChessPiece {
  color: PieceColor;
  type: PieceType;
}

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface ChessMove {
  from: [number, number];
  to: [number, number];
  promotion?: PieceType;
  isCastle?: 'K' | 'Q';
  isEnPassant?: boolean;
}

export interface ChessSnapshot {
  board: (ChessPiece | null)[][];
  turn: PieceColor;
  castling: CastlingRights;
  enPassant: [number, number] | null;
  halfMoveClock: number;
  moveCount: number;
  lastMove: { from: [number, number]; to: [number, number] } | null;
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
}

export interface ChessState extends ChessSnapshot {
  inCheck: PieceColor | null;
  status: 'playing' | 'checkmate' | 'stalemate' | 'draw';
  winner: PieceColor | null;
  statusText: string;
  history: ChessSnapshot[];
}

export const CHESS_WINS_STORAGE_KEY = 'mexi_chess_wins_v1';

export const PIECE_VALUES: Record<PieceType, number> = {
  P: 100,
  N: 320,
  B: 330,
  R: 500,
  Q: 900,
  K: 20000,
};

const PAWN_PST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5, 5, 10, 28, 28, 10, 5, 5],
  [0, 0, 0, 24, 24, 0, 0, 0],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [5, 10, 10, -22, -22, 10, 10, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const KNIGHT_PST = [
  [-50, -40, -30, -30, -30, -30, -40, -50],
  [-40, -20, 0, 0, 0, 0, -20, -40],
  [-30, 0, 12, 16, 16, 12, 0, -30],
  [-30, 6, 16, 22, 22, 16, 6, -30],
  [-30, 0, 16, 22, 22, 16, 0, -30],
  [-30, 6, 12, 16, 16, 12, 6, -30],
  [-40, -20, 0, 6, 6, 0, -20, -40],
  [-50, -40, -30, -30, -30, -30, -40, -50],
];

const BISHOP_PST = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 8, 12, 12, 8, 0, -10],
  [-10, 6, 6, 12, 12, 6, 6, -10],
  [-10, 0, 12, 12, 12, 12, 0, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 6, 0, 0, 0, 0, 6, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const ROOK_PST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [8, 14, 14, 14, 14, 14, 14, 8],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [0, 0, 0, 6, 6, 0, 0, 0],
];

const QUEEN_PST = [
  [-20, -10, -10, -5, -5, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 6, 6, 6, 6, 0, -10],
  [-5, 0, 6, 6, 6, 6, 0, -5],
  [0, 0, 6, 6, 6, 6, 0, -5],
  [-10, 5, 6, 6, 6, 6, 0, -10],
  [-10, 0, 5, 0, 0, 0, 0, -10],
  [-20, -10, -10, -5, -5, -10, -10, -20],
];

const KING_MID_PST = [
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [20, 20, 0, 0, 0, 0, 20, 20],
  [20, 32, 10, 0, 0, 10, 32, 20],
];

export function loadChessWins(): number {
  try {
    const raw = localStorage.getItem(CHESS_WINS_STORAGE_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function saveChessWins(wins: number): void {
  try {
    localStorage.setItem(CHESS_WINS_STORAGE_KEY, String(Math.max(0, Math.floor(wins))));
  } catch {
    // ignore storage quota errors
  }
}

function cloneBoard(board: (ChessPiece | null)[][]): (ChessPiece | null)[][] {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function createInitialBoard(): (ChessPiece | null)[][] {
  const backRow: PieceType[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  const board: (ChessPiece | null)[][] = Array.from({ length: 8 }, () =>
    Array<ChessPiece | null>(8).fill(null)
  );
  for (let c = 0; c < 8; c++) {
    board[0][c] = { color: 'b', type: backRow[c] };
    board[1][c] = { color: 'b', type: 'P' };
    board[6][c] = { color: 'w', type: 'P' };
    board[7][c] = { color: 'w', type: backRow[c] };
  }
  return board;
}

export function createChessGame(): ChessState {
  return {
    board: createInitialBoard(),
    turn: 'w',
    castling: { wK: true, wQ: true, bK: true, bQ: true },
    enPassant: null,
    halfMoveClock: 0,
    moveCount: 0,
    lastMove: null,
    capturedByWhite: [],
    capturedByBlack: [],
    inCheck: null,
    status: 'playing',
    winner: null,
    statusText: 'Your turn (White) · Make your opening move',
    history: [],
  };
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function opposite(color: PieceColor): PieceColor {
  return color === 'w' ? 'b' : 'w';
}

export function findKing(board: (ChessPiece | null)[][], color: PieceColor): [number, number] | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'K') {
        return [r, c];
      }
    }
  }
  return null;
}

export function isSquareAttacked(
  board: (ChessPiece | null)[][],
  targetR: number,
  targetC: number,
  byColor: PieceColor
): boolean {
  // Pawns
  const pawnDir = byColor === 'w' ? 1 : -1;
  for (const dc of [-1, 1]) {
    const pr = targetR + pawnDir;
    const pc = targetC + dc;
    if (inBounds(pr, pc)) {
      const p = board[pr][pc];
      if (p && p.color === byColor && p.type === 'P') return true;
    }
  }

  // Knights
  const knightSteps = [
    [-2, -1],
    [-2, 1],
    [-1, -2],
    [-1, 2],
    [1, -2],
    [1, 2],
    [2, -1],
    [2, 1],
  ];
  for (const [dr, dc] of knightSteps) {
    const nr = targetR + dr;
    const nc = targetC + dc;
    if (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === 'N') return true;
    }
  }

  // Kings
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const kr = targetR + dr;
      const kc = targetC + dc;
      if (inBounds(kr, kc)) {
        const p = board[kr][kc];
        if (p && p.color === byColor && p.type === 'K') return true;
      }
    }
  }

  // Orthogonal (Rook / Queen)
  const orthoDirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (const [dr, dc] of orthoDirs) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && (p.type === 'R' || p.type === 'Q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // Diagonal (Bishop / Queen)
  const diagDirs = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  for (const [dr, dc] of diagDirs) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && (p.type === 'B' || p.type === 'Q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  return false;
}

function isKingInCheck(board: (ChessPiece | null)[][], color: PieceColor): boolean {
  const kingPos = findKing(board, color);
  if (!kingPos) return false;
  return isSquareAttacked(board, kingPos[0], kingPos[1], opposite(color));
}

function generatePseudoMoves(
  board: (ChessPiece | null)[][],
  color: PieceColor,
  castling: CastlingRights,
  enPassant: [number, number] | null
): ChessMove[] {
  const moves: ChessMove[] = [];
  const opp = opposite(color);

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.color !== color) continue;

      if (piece.type === 'P') {
        const dir = color === 'w' ? -1 : 1;
        const startRow = color === 'w' ? 6 : 1;
        const promoRow = color === 'w' ? 0 : 7;

        const r1 = r + dir;
        if (inBounds(r1, c) && !board[r1][c]) {
          if (r1 === promoRow) {
            moves.push({ from: [r, c], to: [r1, c], promotion: 'Q' });
            moves.push({ from: [r, c], to: [r1, c], promotion: 'N' });
          } else {
            moves.push({ from: [r, c], to: [r1, c] });
            const r2 = r + dir * 2;
            if (r === startRow && !board[r2][c]) {
              moves.push({ from: [r, c], to: [r2, c] });
            }
          }
        }

        for (const dc of [-1, 1]) {
          const tc = c + dc;
          if (!inBounds(r1, tc)) continue;
          const target = board[r1][tc];
          if (target && target.color === opp) {
            if (r1 === promoRow) {
              moves.push({ from: [r, c], to: [r1, tc], promotion: 'Q' });
              moves.push({ from: [r, c], to: [r1, tc], promotion: 'N' });
            } else {
              moves.push({ from: [r, c], to: [r1, tc] });
            }
          } else if (enPassant && enPassant[0] === r1 && enPassant[1] === tc) {
            moves.push({ from: [r, c], to: [r1, tc], isEnPassant: true });
          }
        }
      } else if (piece.type === 'N') {
        const steps = [
          [-2, -1],
          [-2, 1],
          [-1, -2],
          [-1, 2],
          [1, -2],
          [1, 2],
          [2, -1],
          [2, 1],
        ];
        for (const [dr, dc] of steps) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const target = board[nr][nc];
          if (!target || target.color === opp) {
            moves.push({ from: [r, c], to: [nr, nc] });
          }
        }
      } else if (piece.type === 'B' || piece.type === 'R' || piece.type === 'Q') {
        const dirs =
          piece.type === 'B'
            ? [
                [-1, -1],
                [-1, 1],
                [1, -1],
                [1, 1],
              ]
            : piece.type === 'R'
              ? [
                  [-1, 0],
                  [1, 0],
                  [0, -1],
                  [0, 1],
                ]
              : [
                  [-1, -1],
                  [-1, 1],
                  [1, -1],
                  [1, 1],
                  [-1, 0],
                  [1, 0],
                  [0, -1],
                  [0, 1],
                ];
        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc)) {
            const target = board[nr][nc];
            if (!target) {
              moves.push({ from: [r, c], to: [nr, nc] });
            } else {
              if (target.color === opp) {
                moves.push({ from: [r, c], to: [nr, nc] });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (piece.type === 'K') {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = board[nr][nc];
            if (!target || target.color === opp) {
              moves.push({ from: [r, c], to: [nr, nc] });
            }
          }
        }

        const homeRow = color === 'w' ? 7 : 0;
        if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, opp)) {
          const canK = color === 'w' ? castling.wK : castling.bK;
          if (
            canK &&
            !board[homeRow][5] &&
            !board[homeRow][6] &&
            board[homeRow][7]?.color === color &&
            board[homeRow][7]?.type === 'R' &&
            !isSquareAttacked(board, homeRow, 5, opp) &&
            !isSquareAttacked(board, homeRow, 6, opp)
          ) {
            moves.push({ from: [homeRow, 4], to: [homeRow, 6], isCastle: 'K' });
          }

          const canQ = color === 'w' ? castling.wQ : castling.bQ;
          if (
            canQ &&
            !board[homeRow][3] &&
            !board[homeRow][2] &&
            !board[homeRow][1] &&
            board[homeRow][0]?.color === color &&
            board[homeRow][0]?.type === 'R' &&
            !isSquareAttacked(board, homeRow, 3, opp) &&
            !isSquareAttacked(board, homeRow, 2, opp)
          ) {
            moves.push({ from: [homeRow, 4], to: [homeRow, 2], isCastle: 'Q' });
          }
        }
      }
    }
  }

  return moves;
}

function executeMoveOnPosition(
  board: (ChessPiece | null)[][],
  castling: CastlingRights,
  move: ChessMove
): {
  nextBoard: (ChessPiece | null)[][];
  nextCastling: CastlingRights;
  nextEnPassant: [number, number] | null;
  captured: PieceType | null;
  wasPawnMove: boolean;
} {
  const nextBoard = cloneBoard(board);
  const nextCastling: CastlingRights = { ...castling };
  const [fr, fc] = move.from;
  const [tr, tc] = move.to;
  const moving = nextBoard[fr][fc]!;
  let captured: PieceType | null = nextBoard[tr][tc]?.type ?? null;
  let nextEnPassant: [number, number] | null = null;

  if (move.isEnPassant) {
    const capRow = moving.color === 'w' ? tr + 1 : tr - 1;
    captured = nextBoard[capRow][tc]?.type ?? 'P';
    nextBoard[capRow][tc] = null;
  }

  nextBoard[fr][fc] = null;
  nextBoard[tr][tc] = {
    color: moving.color,
    type: move.promotion ?? moving.type,
  };

  if (move.isCastle === 'K') {
    nextBoard[tr][5] = nextBoard[tr][7];
    nextBoard[tr][7] = null;
  } else if (move.isCastle === 'Q') {
    nextBoard[tr][3] = nextBoard[tr][0];
    nextBoard[tr][0] = null;
  }

  if (moving.type === 'P' && Math.abs(tr - fr) === 2) {
    nextEnPassant = [(fr + tr) / 2, fc];
  }

  // Update castling rights
  if (moving.type === 'K') {
    if (moving.color === 'w') {
      nextCastling.wK = false;
      nextCastling.wQ = false;
    } else {
      nextCastling.bK = false;
      nextCastling.bQ = false;
    }
  }
  if (moving.type === 'R') {
    if (fr === 7 && fc === 7) nextCastling.wK = false;
    if (fr === 7 && fc === 0) nextCastling.wQ = false;
    if (fr === 0 && fc === 7) nextCastling.bK = false;
    if (fr === 0 && fc === 0) nextCastling.bQ = false;
  }
  if (tr === 0 && tc === 7) nextCastling.bK = false;
  if (tr === 0 && tc === 0) nextCastling.bQ = false;
  if (tr === 7 && tc === 7) nextCastling.wK = false;
  if (tr === 7 && tc === 0) nextCastling.wQ = false;

  return {
    nextBoard,
    nextCastling,
    nextEnPassant,
    captured,
    wasPawnMove: moving.type === 'P',
  };
}

export function getLegalMovesForColor(
  board: (ChessPiece | null)[][],
  color: PieceColor,
  castling: CastlingRights,
  enPassant: [number, number] | null
): ChessMove[] {
  const pseudo = generatePseudoMoves(board, color, castling, enPassant);
  return pseudo.filter((move) => {
    const { nextBoard } = executeMoveOnPosition(board, castling, move);
    return !isKingInCheck(nextBoard, color);
  });
}

export function getLegalMovesFromSquare(state: ChessState, row: number, col: number): ChessMove[] {
  if (state.status !== 'playing') return [];
  const piece = state.board[row][col];
  if (!piece || piece.color !== state.turn) return [];
  return getLegalMovesForColor(state.board, state.turn, state.castling, state.enPassant).filter(
    (m) => m.from[0] === row && m.from[1] === col
  );
}

function hasInsufficientMaterial(board: (ChessPiece | null)[][]): boolean {
  const minorPieces: Array<{ color: PieceColor; type: PieceType; squareColor: number }> = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.type === 'K') continue;
      if (p.type === 'P' || p.type === 'R' || p.type === 'Q') return false;
      minorPieces.push({ color: p.color, type: p.type, squareColor: (r + c) % 2 });
    }
  }
  if (minorPieces.length <= 1) return true;
  if (
    minorPieces.length === 2 &&
    minorPieces[0].type === 'B' &&
    minorPieces[1].type === 'B' &&
    minorPieces[0].squareColor === minorPieces[1].squareColor
  ) {
    return true;
  }
  return false;
}

export function applyChessMove(state: ChessState, move: ChessMove): ChessState {
  if (state.status !== 'playing') return state;

  const snapshot: ChessSnapshot = {
    board: cloneBoard(state.board),
    turn: state.turn,
    castling: { ...state.castling },
    enPassant: state.enPassant ? [...state.enPassant] : null,
    halfMoveClock: state.halfMoveClock,
    moveCount: state.moveCount,
    lastMove: state.lastMove
      ? { from: [...state.lastMove.from], to: [...state.lastMove.to] }
      : null,
    capturedByWhite: [...state.capturedByWhite],
    capturedByBlack: [...state.capturedByBlack],
  };

  const { nextBoard, nextCastling, nextEnPassant, captured, wasPawnMove } = executeMoveOnPosition(
    state.board,
    state.castling,
    move
  );

  const nextCapturedWhite = [...state.capturedByWhite];
  const nextCapturedBlack = [...state.capturedByBlack];
  if (captured) {
    if (state.turn === 'w') nextCapturedWhite.push(captured);
    else nextCapturedBlack.push(captured);
  }

  const nextTurn = opposite(state.turn);
  const nextHalfMove = captured || wasPawnMove ? 0 : state.halfMoveClock + 1;
  const nextMoveCount = state.moveCount + 1;
  const oppInCheck = isKingInCheck(nextBoard, nextTurn);
  const oppLegalMoves = getLegalMovesForColor(nextBoard, nextTurn, nextCastling, nextEnPassant);

  let status: ChessState['status'] = 'playing';
  let winner: ChessState['winner'] = null;
  let statusText =
    nextTurn === 'w'
      ? oppInCheck
        ? 'Check! Your move (White)'
        : 'Your turn (White)'
      : oppInCheck
        ? 'Check! AI is thinking...'
        : 'AI is thinking...';

  if (oppLegalMoves.length === 0) {
    if (oppInCheck) {
      status = 'checkmate';
      winner = state.turn;
      statusText =
        winner === 'w' ? 'Checkmate! You beat the AI!' : 'Checkmate! AI wins this match.';
    } else {
      status = 'stalemate';
      statusText = 'Stalemate! Match ended in a draw.';
    }
  } else if (nextHalfMove >= 100 || hasInsufficientMaterial(nextBoard)) {
    status = 'draw';
    statusText = 'Draw by insufficient material or 50-move rule.';
  }

  return {
    board: nextBoard,
    turn: nextTurn,
    castling: nextCastling,
    enPassant: nextEnPassant,
    halfMoveClock: nextHalfMove,
    moveCount: nextMoveCount,
    lastMove: { from: move.from, to: move.to },
    capturedByWhite: nextCapturedWhite,
    capturedByBlack: nextCapturedBlack,
    inCheck: oppInCheck ? nextTurn : null,
    status,
    winner,
    statusText,
    history: [...state.history.slice(-29), snapshot],
  };
}

export function undoLastTurn(state: ChessState): ChessState {
  if (state.history.length === 0) return state;
  // Pop back to player's turn (usually 2 plies back if AI already moved, else 1 ply)
  const stepsBack = state.turn === 'w' && state.history.length >= 2 ? 2 : 1;
  const targetIdx = state.history.length - stepsBack;
  const snap = state.history[targetIdx];
  const inCheck = isKingInCheck(snap.board, snap.turn);

  return {
    ...snap,
    board: cloneBoard(snap.board),
    castling: { ...snap.castling },
    capturedByWhite: [...snap.capturedByWhite],
    capturedByBlack: [...snap.capturedByBlack],
    inCheck: inCheck ? snap.turn : null,
    status: 'playing',
    winner: null,
    statusText: inCheck ? 'Check! Your move (White)' : 'Your turn (White)',
    history: state.history.slice(0, targetIdx),
  };
}

// --- Alpha-Beta Chess Engine ---

function evaluatePosition(board: (ChessPiece | null)[][]): number {
  let score = 0; // positive = Black (AI) advantage, negative = White advantage
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const pstRow = p.color === 'w' ? r : 7 - r;
      let posBonus = 0;
      switch (p.type) {
        case 'P':
          posBonus = PAWN_PST[pstRow][c];
          break;
        case 'N':
          posBonus = KNIGHT_PST[pstRow][c];
          break;
        case 'B':
          posBonus = BISHOP_PST[pstRow][c];
          break;
        case 'R':
          posBonus = ROOK_PST[pstRow][c];
          break;
        case 'Q':
          posBonus = QUEEN_PST[pstRow][c];
          break;
        case 'K':
          posBonus = KING_MID_PST[pstRow][c];
          break;
      }
      const total = PIECE_VALUES[p.type] + posBonus;
      score += p.color === 'b' ? total : -total;
    }
  }
  return score;
}

function scoreMoveOrdering(board: (ChessPiece | null)[][], move: ChessMove): number {
  let s = 0;
  const victim = board[move.to[0]][move.to[1]];
  const attacker = board[move.from[0]][move.from[1]];
  if (victim && attacker) {
    s += 10 * PIECE_VALUES[victim.type] - PIECE_VALUES[attacker.type];
  } else if (move.isEnPassant) {
    s += 900;
  }
  if (move.promotion) {
    s += PIECE_VALUES[move.promotion] * 8;
  }
  if (move.isCastle) {
    s += 140;
  }
  // Slight center preference
  const centerDist = Math.abs(3.5 - move.to[0]) + Math.abs(3.5 - move.to[1]);
  s += Math.round((7 - centerDist) * 4);
  return s;
}

function orderMoves(board: (ChessPiece | null)[][], moves: ChessMove[]): ChessMove[] {
  return [...moves].sort((a, b) => scoreMoveOrdering(board, b) - scoreMoveOrdering(board, a));
}

function quiescence(
  board: (ChessPiece | null)[][],
  color: PieceColor,
  castling: CastlingRights,
  enPassant: [number, number] | null,
  alpha: number,
  beta: number,
  maximizing: boolean,
  qDepth: number
): number {
  const standPat = evaluatePosition(board);
  if (qDepth <= 0) return standPat;

  if (maximizing) {
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;
    const captures = orderMoves(
      board,
      getLegalMovesForColor(board, color, castling, enPassant).filter(
        (m) => Boolean(board[m.to[0]][m.to[1]]) || m.isEnPassant || Boolean(m.promotion)
      )
    );
    for (const move of captures) {
      const { nextBoard, nextCastling, nextEnPassant } = executeMoveOnPosition(
        board,
        castling,
        move
      );
      const score = quiescence(
        nextBoard,
        opposite(color),
        nextCastling,
        nextEnPassant,
        alpha,
        beta,
        false,
        qDepth - 1
      );
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  if (standPat <= alpha) return alpha;
  if (standPat < beta) beta = standPat;
  const captures = orderMoves(
    board,
    getLegalMovesForColor(board, color, castling, enPassant).filter(
      (m) => Boolean(board[m.to[0]][m.to[1]]) || m.isEnPassant || Boolean(m.promotion)
    )
  );
  for (const move of captures) {
    const { nextBoard, nextCastling, nextEnPassant } = executeMoveOnPosition(board, castling, move);
    const score = quiescence(
      nextBoard,
      opposite(color),
      nextCastling,
      nextEnPassant,
      alpha,
      beta,
      true,
      qDepth - 1
    );
    if (score <= alpha) return alpha;
    if (score < beta) beta = score;
  }
  return beta;
}

function alphaBeta(
  board: (ChessPiece | null)[][],
  color: PieceColor,
  castling: CastlingRights,
  enPassant: [number, number] | null,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  useQuiescence: boolean
): number {
  const moves = getLegalMovesForColor(board, color, castling, enPassant);
  if (moves.length === 0) {
    if (isKingInCheck(board, color)) {
      return maximizing ? -50000 - depth : 50000 + depth;
    }
    return 0; // stalemate
  }
  if (depth === 0) {
    return useQuiescence
      ? quiescence(board, color, castling, enPassant, alpha, beta, maximizing, 2)
      : evaluatePosition(board);
  }

  const ordered = orderMoves(board, moves);
  if (maximizing) {
    let best = -Infinity;
    for (const move of ordered) {
      const { nextBoard, nextCastling, nextEnPassant } = executeMoveOnPosition(
        board,
        castling,
        move
      );
      const val = alphaBeta(
        nextBoard,
        opposite(color),
        nextCastling,
        nextEnPassant,
        depth - 1,
        alpha,
        beta,
        false,
        useQuiescence
      );
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  let best = Infinity;
  for (const move of ordered) {
    const { nextBoard, nextCastling, nextEnPassant } = executeMoveOnPosition(board, castling, move);
    const val = alphaBeta(
      nextBoard,
      opposite(color),
      nextCastling,
      nextEnPassant,
      depth - 1,
      alpha,
      beta,
      true,
      useQuiescence
    );
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (alpha >= beta) break;
  }
  return best;
}

export function chooseBestChessMove(
  state: ChessState,
  difficulty: ChessDifficulty
): ChessMove | null {
  if (state.status !== 'playing') return null;
  const moves = orderMoves(
    state.board,
    getLegalMovesForColor(state.board, state.turn, state.castling, state.enPassant)
  );
  if (moves.length === 0) return null;

  const depth = difficulty === 'medium' ? 2 : 3;
  const useQuiescence = difficulty === 'master';
  const maximizing = state.turn === 'b';

  let bestMove = moves[0];
  let bestScore = maximizing ? -Infinity : Infinity;

  for (const move of moves) {
    const { nextBoard, nextCastling, nextEnPassant } = executeMoveOnPosition(
      state.board,
      state.castling,
      move
    );
    const score = alphaBeta(
      nextBoard,
      opposite(state.turn),
      nextCastling,
      nextEnPassant,
      depth - 1,
      -Infinity,
      Infinity,
      !maximizing,
      useQuiescence
    );

    if (maximizing) {
      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    } else if (score < bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  return bestMove;
}
