import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RotateCcw } from 'lucide-react';
import { createNewGame, Game2048State, moveBoard, SwipeDirection } from '../utils/game2048';

interface MiniGameViewProps {
  highScore: number;
  onScoreChange: (score: number) => void;
}

function tileStyle(value: number): { bg: string; fg: string } {
  switch (value) {
    case 0:
      return { bg: 'bg-white/60 dark:bg-[#171E2C]/65', fg: 'text-transparent' };
    case 2:
      return { bg: 'bg-[#EEF2F6]', fg: 'text-[#1E293B]' };
    case 4:
      return { bg: 'bg-[#DBEAFE]', fg: 'text-[#1E3A8A]' };
    case 8:
      return { bg: 'bg-[#FED7AA]', fg: 'text-[#7C2D12]' };
    case 16:
      return { bg: 'bg-[#FDBA74]', fg: 'text-[#7C2D12]' };
    case 32:
      return { bg: 'bg-[#FCA5A5]', fg: 'text-[#7F1D1D]' };
    case 64:
      return { bg: 'bg-[#F87171]', fg: 'text-white' };
    case 128:
      return { bg: 'bg-[#FDE047]', fg: 'text-[#713F12]' };
    case 256:
      return { bg: 'bg-[#FACC15]', fg: 'text-[#713F12]' };
    case 512:
      return { bg: 'bg-[#34D399]', fg: 'text-[#064E3B]' };
    case 1024:
      return { bg: 'bg-[#2DD4BF]', fg: 'text-[#134E4A]' };
    default:
      return { bg: 'bg-[#1A56DB]', fg: 'text-white' };
  }
}

export const MiniGameView: React.FC<MiniGameViewProps> = ({ highScore, onScoreChange }) => {
  const [game, setGame] = useState<Game2048State>(() => createNewGame());
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  const handleMove = useCallback(
    (direction: SwipeDirection) => {
      setGame((prev) => {
        const next = moveBoard(prev, direction);
        if (next.score > prev.score) {
          onScoreChange(next.score);
        }
        return next;
      });
    },
    [onScoreChange]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'ArrowUp' || e.key === 'w') {
        e.preventDefault();
        handleMove('UP');
      } else if (e.key === 'ArrowDown' || e.key === 's') {
        e.preventDefault();
        handleMove('DOWN');
      } else if (e.key === 'ArrowLeft' || e.key === 'a') {
        e.preventDefault();
        handleMove('LEFT');
      } else if (e.key === 'ArrowRight' || e.key === 'd') {
        e.preventDefault();
        handleMove('RIGHT');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleMove]);

  const showWin = game.hasWon && !game.keepPlayingAfterWin;
  const bestDisplayed = Math.max(highScore, game.score);

  return (
    <div className="flex flex-col h-full overflow-y-auto px-4 pt-4 pb-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            2048 Puzzle
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Swipe, use arrow keys, or tap controls
          </p>
        </div>

        <button
          type="button"
          onClick={() => setGame(createNewGame())}
          className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#171E2C] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restart
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="rounded-2xl bg-[#DCE6FF] dark:bg-[#153E99] px-4 py-3">
          <div className="text-xs font-medium text-[#001947]/80 dark:text-[#DCE6FF]/80">
            Score
          </div>
          <div className="text-2xl font-bold text-[#001947] dark:text-white tabular-nums mt-0.5">
            {game.score}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 px-4 py-3">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            High Score
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
            {bestDisplayed}
          </div>
        </div>
      </div>

      <div className="relative mx-auto w-full max-w-[340px]">
        <div
          onPointerDown={(e) => {
            dragStart.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={(e) => {
            if (!dragStart.current) return;
            const dx = e.clientX - dragStart.current.x;
            const dy = e.clientY - dragStart.current.y;
            dragStart.current = null;
            if (Math.abs(dx) < 28 && Math.abs(dy) < 28) return;
            if (Math.abs(dx) > Math.abs(dy)) {
              handleMove(dx > 0 ? 'RIGHT' : 'LEFT');
            } else {
              handleMove(dy > 0 ? 'DOWN' : 'UP');
            }
          }}
          className="aspect-square w-full rounded-3xl bg-[#EDF1F7] dark:bg-[#212B3D] p-2.5 grid grid-cols-4 grid-rows-4 gap-2.5 touch-none select-none"
        >
          {game.board.flatMap((row, r) =>
            row.map((val, c) => {
              const { bg, fg } = tileStyle(val);
              return (
                <div
                  key={`${r}-${c}`}
                  className={`rounded-2xl flex items-center justify-center font-bold tabular-nums transition-colors duration-150 ${bg} ${fg} ${
                    val >= 1024 ? 'text-lg' : val >= 128 ? 'text-xl' : 'text-2xl'
                  }`}
                >
                  {val > 0 ? val : ''}
                </div>
              );
            })
          )}
        </div>

        {(showWin || game.isGameOver) && (
          <div className="absolute inset-0 rounded-3xl bg-slate-900/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center">
            <h3 className="text-xl font-bold text-white">
              {showWin ? 'You reached 2048!' : 'Game Over'}
            </h3>
            <p className="text-sm text-slate-200 mt-1 tabular-nums">
              Final score: {game.score}
            </p>
            <div className="flex items-center gap-2.5 mt-4">
              {showWin && (
                <button
                  type="button"
                  onClick={() => setGame((prev) => ({ ...prev, keepPlayingAfterWin: true }))}
                  className="min-h-[44px] px-4 rounded-xl bg-[#1A56DB] text-white text-xs font-semibold cursor-pointer"
                >
                  Keep Playing
                </button>
              )}
              <button
                type="button"
                onClick={() => setGame(createNewGame())}
                className="min-h-[44px] px-4 rounded-xl bg-white text-slate-900 text-xs font-semibold cursor-pointer"
              >
                {showWin ? 'New Game' : 'Play Again'}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="mt-5 flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => handleMove('UP')}
          className="w-12 h-12 rounded-2xl bg-[#E3E9F4] dark:bg-[#212B3D] text-slate-800 dark:text-slate-100 hover:bg-[#D5DFEE] dark:hover:bg-[#2B374E] flex items-center justify-center transition-colors cursor-pointer"
          aria-label="Move Up"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => handleMove('LEFT')}
            className="w-12 h-12 rounded-2xl bg-[#E3E9F4] dark:bg-[#212B3D] text-slate-800 dark:text-slate-100 hover:bg-[#D5DFEE] dark:hover:bg-[#2B374E] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Move Left"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => handleMove('DOWN')}
            className="w-12 h-12 rounded-2xl bg-[#E3E9F4] dark:bg-[#212B3D] text-slate-800 dark:text-slate-100 hover:bg-[#D5DFEE] dark:hover:bg-[#2B374E] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Move Down"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => handleMove('RIGHT')}
            className="w-12 h-12 rounded-2xl bg-[#E3E9F4] dark:bg-[#212B3D] text-slate-800 dark:text-slate-100 hover:bg-[#D5DFEE] dark:hover:bg-[#2B374E] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Move Right"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
