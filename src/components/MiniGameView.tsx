import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crown, RotateCcw, Trophy, Undo2 } from 'lucide-react';
import {
  applyChessMove,
  ChessDifficulty,
  ChessMove,
  ChessPiece,
  ChessState,
  chooseBestChessMove,
  createChessGame,
  getLegalMovesFromSquare,
  loadChessWins,
  PIECE_VALUES,
  PieceType,
  saveChessWins,
  undoLastTurn,
} from '../utils/chessEngine';

const DIFFICULTIES: Array<{ id: ChessDifficulty; label: string }> = [
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
  { id: 'master', label: 'Master' },
];

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function ChessPieceSvg({ piece }: { piece: ChessPiece }) {
  const isWhite = piece.color === 'w';
  const fill = isWhite ? '#F8FAFC' : '#111827';
  const stroke = isWhite ? '#1E293B' : '#E2E8F0';
  const detailStroke = isWhite ? '#334155' : '#94A3B8';

  switch (piece.type) {
    case 'P':
      return (
        <svg viewBox="0 0 45 45" className="w-[78%] h-[78%] drop-shadow-xs">
          <path
            d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'R':
      return (
        <svg viewBox="0 0 45 45" className="w-[80%] h-[80%] drop-shadow-xs">
          <g fill={fill} stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" />
            <path d="M34 14l-3 3H14l-3-3" />
            <path d="M31 17v12.5H14V17" />
            <path d="M31 29.5l1.5 2.5h-20l1.5-2.5" />
            <path d="M11 14h23" fill="none" stroke={detailStroke} strokeWidth="1.5" />
          </g>
        </svg>
      );
    case 'N':
      return (
        <svg viewBox="0 0 45 45" className="w-[82%] h-[82%] drop-shadow-xs">
          <g fill={fill} stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
            <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" />
            <circle cx="15" cy="15.5" r="1.2" fill={detailStroke} stroke="none" />
          </g>
        </svg>
      );
    case 'B':
      return (
        <svg viewBox="0 0 45 45" className="w-[82%] h-[82%] drop-shadow-xs">
          <g fill={fill} stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z" />
            <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
            <circle cx="22.5" cy="8" r="2.5" />
            <path d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5" fill="none" stroke={detailStroke} strokeWidth="1.6" />
          </g>
        </svg>
      );
    case 'Q':
      return (
        <svg viewBox="0 0 45 45" className="w-[84%] h-[84%] drop-shadow-xs">
          <g fill={fill} stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="6" cy="12" r="2.4" />
            <circle cx="14" cy="9" r="2.4" />
            <circle cx="22.5" cy="8" r="2.4" />
            <circle cx="31" cy="9" r="2.4" />
            <circle cx="39" cy="12" r="2.4" />
            <path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" />
            <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" />
          </g>
        </svg>
      );
    case 'K':
      return (
        <svg viewBox="0 0 45 45" className="w-[84%] h-[84%] drop-shadow-xs">
          <g fill={fill} stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22.5 11.63V6M20 8h5" fill="none" stroke={stroke} strokeWidth="2.2" />
            <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" />
            <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" />
            <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0" fill="none" stroke={detailStroke} strokeWidth="1.5" />
          </g>
        </svg>
      );
  }
}

const PROMO_PIECES: PieceType[] = ['Q', 'R', 'B', 'N'];

export const MiniGameView: React.FC = () => {
  const [difficulty, setDifficulty] = useState<ChessDifficulty>('hard');
  const [game, setGame] = useState<ChessState>(() => createChessGame());
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [pendingPromo, setPendingPromo] = useState<ChessMove | null>(null);
  const [wins, setWins] = useState<number>(() => loadChessWins());
  const recordedWinRef = useRef(false);

  const legalMovesFromSelected = useMemo(() => {
    if (!selected || game.turn !== 'w' || game.status !== 'playing') return [];
    return getLegalMovesFromSquare(game, selected[0], selected[1]);
  }, [game, selected]);

  const startNewGame = useCallback((nextDiff: ChessDifficulty = difficulty) => {
    recordedWinRef.current = false;
    setDifficulty(nextDiff);
    setSelected(null);
    setPendingPromo(null);
    setGame(createChessGame());
  }, [difficulty]);

  // Record human victory
  useEffect(() => {
    if (game.status === 'checkmate' && game.winner === 'w' && !recordedWinRef.current) {
      recordedWinRef.current = true;
      setWins((prev) => {
        const next = prev + 1;
        saveChessWins(next);
        return next;
      });
    }
  }, [game.status, game.winner]);

  // AI turn trigger
  useEffect(() => {
    if (game.status !== 'playing' || game.turn !== 'b') return;
    const timer = window.setTimeout(() => {
      const aiMove = chooseBestChessMove(game, difficulty);
      if (aiMove) {
        setGame((prev) => applyChessMove(prev, aiMove));
      }
    }, 140);
    return () => window.clearTimeout(timer);
  }, [difficulty, game]);

  const handleSquareTap = (r: number, c: number) => {
    if (game.status !== 'playing' || game.turn !== 'w' || pendingPromo) return;

    const matchingMoves = legalMovesFromSelected.filter(
      (m) => m.to[0] === r && m.to[1] === c
    );
    if (matchingMoves.length > 0) {
      if (matchingMoves.some((m) => m.promotion)) {
        setPendingPromo(matchingMoves[0]);
      } else {
        setSelected(null);
        setGame((prev) => applyChessMove(prev, matchingMoves[0]));
      }
      return;
    }

    const clickedPiece = game.board[r][c];
    if (clickedPiece && clickedPiece.color === 'w') {
      if (selected && selected[0] === r && selected[1] === c) {
        setSelected(null);
      } else {
        setSelected([r, c]);
      }
    } else {
      setSelected(null);
    }
  };

  const handlePickPromotion = (promoType: PieceType) => {
    if (!pendingPromo) return;
    const move: ChessMove = { ...pendingPromo, promotion: promoType };
    setPendingPromo(null);
    setSelected(null);
    setGame((prev) => applyChessMove(prev, move));
  };

  const materialBalance = useMemo(() => {
    let whiteMat = 0;
    let blackMat = 0;
    for (const p of game.capturedByWhite) whiteMat += PIECE_VALUES[p];
    for (const p of game.capturedByBlack) blackMat += PIECE_VALUES[p];
    return Math.round((whiteMat - blackMat) / 100);
  }, [game.capturedByBlack, game.capturedByWhite]);

  const isAiThinking = game.status === 'playing' && game.turn === 'b';

  return (
    <div className="flex flex-col h-full overflow-y-auto px-3.5 pt-3 pb-5 bg-[#F6F7FB] dark:bg-[#0A0C10]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 mb-2.5 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              Master Chess
            </h2>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-500 text-[11px] font-bold tabular-nums">
              <Trophy className="w-3 h-3" />
              {wins}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Outsmart the strategy engine · You play White
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={game.history.length === 0 || isAiThinking}
            onClick={() => {
              setSelected(null);
              setPendingPromo(null);
              setGame((prev) => undoLastTurn(prev));
            }}
            aria-label="Undo Move"
            className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-[#242B3D] bg-white dark:bg-[#111622] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </button>

          <button
            type="button"
            onClick={() => startNewGame(difficulty)}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#242B3D] bg-white dark:bg-[#111622] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#192030] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New
          </button>
        </div>
      </div>

      {/* Difficulty Selector */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#111622] border border-slate-200/70 dark:border-[#1E2638] mb-2.5 shrink-0">
        {DIFFICULTIES.map((d) => {
          const active = difficulty === d.id;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => startNewGame(d.id)}
              className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-white dark:bg-[#1B2233] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {d.label}
            </button>
          );
        })}
      </div>

      {/* Top AI Player Strip */}
      <div className="w-full max-w-[380px] mx-auto mb-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-3 h-3 rounded-full bg-slate-900 border border-slate-400 shrink-0" />
          <span className="text-xs font-bold text-slate-900 dark:text-white">
            AI ({difficulty.charAt(0).toUpperCase() + difficulty.slice(1)})
          </span>
          {isAiThinking && (
            <span className="w-3 h-3 rounded-full border-2 border-[#5458F7] border-t-transparent animate-spin" />
          )}
        </div>
        <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="tabular-nums font-medium">
            {game.capturedByBlack.length > 0 ? `${game.capturedByBlack.length} captured` : ''}
          </span>
          {materialBalance < 0 && (
            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#1C2436] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
              +{Math.abs(materialBalance)}
            </span>
          )}
        </div>
      </div>

      {/* 8x8 Chess Board */}
      <div className="relative w-full max-w-[380px] aspect-square mx-auto rounded-2xl overflow-hidden border-2 border-slate-300 dark:border-[#2B354C] shadow-lg select-none touch-manipulation">
        <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
          {game.board.flatMap((row, r) =>
            row.map((piece, c) => {
              const isDarkSquare = (r + c) % 2 === 1;
              const isSelected = selected && selected[0] === r && selected[1] === c;
              const isLastFrom =
                game.lastMove && game.lastMove.from[0] === r && game.lastMove.from[1] === c;
              const isLastTo =
                game.lastMove && game.lastMove.to[0] === r && game.lastMove.to[1] === c;
              const isLegalTarget = legalMovesFromSelected.some(
                (m) => m.to[0] === r && m.to[1] === c
              );
              const isKingCheck =
                piece && piece.type === 'K' && game.inCheck === piece.color;

              let bgClass = isDarkSquare ? 'bg-[#4E6B8F]' : 'bg-[#E2E8F0]';
              if (isSelected) bgClass = 'bg-[#6366F1]';
              else if (isLastFrom || isLastTo) {
                bgClass = isDarkSquare ? 'bg-[#5A7552]' : 'bg-[#CBD98D]';
              }

              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onClick={() => handleSquareTap(r, c)}
                  aria-label={`Square ${FILES[c]}${8 - r}`}
                  className={`relative flex items-center justify-center transition-colors cursor-pointer ${bgClass}`}
                >
                  {/* Rank & File Edge Coordinates */}
                  {c === 0 && (
                    <span
                      className={`absolute top-0.5 left-1 text-[9px] font-bold leading-none pointer-events-none ${
                        isDarkSquare ? 'text-white/60' : 'text-slate-600/70'
                      }`}
                    >
                      {8 - r}
                    </span>
                  )}
                  {r === 7 && (
                    <span
                      className={`absolute bottom-0.5 right-1 text-[9px] font-bold leading-none pointer-events-none ${
                        isDarkSquare ? 'text-white/60' : 'text-slate-600/70'
                      }`}
                    >
                      {FILES[c]}
                    </span>
                  )}

                  {/* Check Indicator */}
                  {isKingCheck && (
                    <span className="absolute inset-1 rounded-full bg-red-500/65 animate-pulse pointer-events-none" />
                  )}

                  {/* Piece */}
                  {piece && <ChessPieceSvg piece={piece} />}

                  {/* Legal Move Indicator */}
                  {isLegalTarget && !piece && (
                    <span className="w-[28%] h-[28%] rounded-full bg-slate-900/35 pointer-events-none" />
                  )}
                  {isLegalTarget && piece && (
                    <span className="absolute inset-1 rounded-full border-[3px] border-rose-500/85 pointer-events-none" />
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Pawn Promotion Picker */}
        {pendingPromo && (
          <div className="absolute inset-0 z-30 bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-center p-4">
            <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-[#242B3D] p-4 shadow-xl text-center space-y-3">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Promote Pawn
              </div>
              <div className="flex items-center gap-2">
                {PROMO_PIECES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => handlePickPromotion(type)}
                    className="w-13 h-13 rounded-xl bg-slate-100 dark:bg-[#1B2233] hover:bg-indigo-500/20 border border-slate-200 dark:border-[#2A344B] flex items-center justify-center cursor-pointer"
                    aria-label={`Promote to ${type}`}
                  >
                    <ChessPieceSvg piece={{ color: 'w', type }} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Match Result Overlay */}
        {game.status !== 'playing' && (
          <div className="absolute inset-0 z-40 bg-slate-950/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center">
            <div
              className={`w-14 h-14 rounded-full flex items-center justify-center text-white shadow-lg mb-3 ${
                game.winner === 'w'
                  ? 'bg-emerald-500'
                  : game.winner === 'b'
                    ? 'bg-rose-500'
                    : 'bg-slate-600'
              }`}
            >
              <Crown className="w-7 h-7" />
            </div>
            <h3 className="text-xl font-bold text-white">
              {game.winner === 'w'
                ? 'Checkmate! You Won!'
                : game.winner === 'b'
                  ? 'Checkmate! AI Wins'
                  : 'Match Drawn'}
            </h3>
            <p className="text-xs text-slate-300 mt-1">{game.statusText}</p>
            <button
              type="button"
              onClick={() => startNewGame(difficulty)}
              className="mt-4 min-h-[44px] px-5 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold cursor-pointer"
            >
              Play Again
            </button>
          </div>
        )}
      </div>

      {/* Bottom You (White) Strip & Live Status */}
      <div className="w-full max-w-[380px] mx-auto mt-1.5 space-y-1.5 shrink-0">
        <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-3 h-3 rounded-full bg-slate-100 border border-slate-500 shrink-0" />
            <span className="text-xs font-bold text-slate-900 dark:text-white">You (White)</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              · {game.statusText}
            </span>
          </div>
          <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
            {materialBalance > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 font-bold text-emerald-400 tabular-nums">
                +{materialBalance}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
