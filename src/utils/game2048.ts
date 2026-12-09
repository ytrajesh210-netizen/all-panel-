export type SwipeDirection = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export interface Game2048State {
  board: number[][];
  score: number;
  hasWon: boolean;
  keepPlayingAfterWin: boolean;
  isGameOver: boolean;
}

function emptyBoard(): number[][] {
  return Array.from({ length: 4 }, () => [0, 0, 0, 0]);
}

function spawnTile(board: number[][]): number[][] {
  const next = board.map((row) => [...row]);
  const emptyCells: Array<[number, number]> = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (next[r][c] === 0) emptyCells.push([r, c]);
    }
  }
  if (emptyCells.length === 0) return next;
  const [r, c] = emptyCells[Math.floor(Math.random() * emptyCells.length)];
  next[r][c] = Math.random() < 0.9 ? 2 : 4;
  return next;
}

export function createNewGame(): Game2048State {
  let board = emptyBoard();
  board = spawnTile(board);
  board = spawnTile(board);
  return {
    board,
    score: 0,
    hasWon: false,
    keepPlayingAfterWin: false,
    isGameOver: false,
  };
}

function slideAndMergeRow(row: number[]): { merged: number[]; points: number; changed: boolean } {
  const compact = row.filter((v) => v !== 0);
  const result: number[] = [];
  let points = 0;
  let i = 0;
  while (i < compact.length) {
    if (i + 1 < compact.length && compact[i] === compact[i + 1]) {
      const combined = compact[i] * 2;
      result.push(combined);
      points += combined;
      i += 2;
    } else {
      result.push(compact[i]);
      i += 1;
    }
  }
  while (result.length < 4) result.push(0);
  const changed = result.some((val, idx) => val !== row[idx]);
  return { merged: result, points, changed };
}

function canMove(board: number[][]): boolean {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const val = board[r][c];
      if (val === 0) return true;
      if (r + 1 < 4 && board[r + 1][c] === val) return true;
      if (c + 1 < 4 && board[r][c + 1] === val) return true;
    }
  }
  return false;
}

export function moveBoard(state: Game2048State, direction: SwipeDirection): Game2048State {
  const showWinDialog = state.hasWon && !state.keepPlayingAfterWin;
  if (state.isGameOver || showWinDialog) return state;

  const next = state.board.map((row) => [...row]);
  let gained = 0;
  let moved = false;

  if (direction === 'LEFT') {
    for (let r = 0; r < 4; r++) {
      const { merged, points, changed } = slideAndMergeRow(next[r]);
      next[r] = merged;
      gained += points;
      if (changed) moved = true;
    }
  } else if (direction === 'RIGHT') {
    for (let r = 0; r < 4; r++) {
      const { merged, points, changed } = slideAndMergeRow([...next[r]].reverse());
      next[r] = [...merged].reverse();
      gained += points;
      if (changed) moved = true;
    }
  } else if (direction === 'UP') {
    for (let c = 0; c < 4; c++) {
      const col = [next[0][c], next[1][c], next[2][c], next[3][c]];
      const { merged, points, changed } = slideAndMergeRow(col);
      for (let r = 0; r < 4; r++) next[r][c] = merged[r];
      gained += points;
      if (changed) moved = true;
    }
  } else if (direction === 'DOWN') {
    for (let c = 0; c < 4; c++) {
      const col = [next[3][c], next[2][c], next[1][c], next[0][c]];
      const { merged, points, changed } = slideAndMergeRow(col);
      const restored = [...merged].reverse();
      for (let r = 0; r < 4; r++) next[r][c] = restored[r];
      gained += points;
      if (changed) moved = true;
    }
  }

  if (!moved) return state;

  const withTile = spawnTile(next);
  const reached2048 = withTile.some((row) => row.some((v) => v >= 2048));
  return {
    board: withTile,
    score: state.score + gained,
    hasWon: state.hasWon || reached2048,
    keepPlayingAfterWin: state.keepPlayingAfterWin,
    isGameOver: !canMove(withTile),
  };
}
