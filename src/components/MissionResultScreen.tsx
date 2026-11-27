import { Award, CheckCircle2, DollarSign, RotateCcw, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { MissionResultOverlay } from '../game/types';

interface MissionResultScreenProps {
  result: MissionResultOverlay | null;
  totalCash: number;
  totalRp: number;
  wasWasted: boolean;
  onContinue: () => void;
  onRetry: () => void;
}

function computeRankInfo(totalRp: number): { rank: number; progressPct: number; rpToNext: number } {
  const rpPerRank = 2500;
  const rank = Math.floor(totalRp / rpPerRank) + 1;
  const intoRank = totalRp % rpPerRank;
  const progressPct = Math.round((intoRank / rpPerRank) * 100);
  return {
    rank,
    progressPct,
    rpToNext: rpPerRank - intoRank,
  };
}

export function MissionResultScreen({
  result,
  totalCash,
  totalRp,
  wasWasted,
  onContinue,
  onRetry,
}: MissionResultScreenProps) {
  const rankInfo = computeRankInfo(totalRp);
  const isPassed = result?.outcome === 'passed';

  return (
    <AnimatePresence>
      {result && (
        <motion.div
          key={`mission-result-${result.id}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/52"
          role="dialog"
          aria-modal="true"
          aria-label={isPassed ? 'Mission Complete' : 'Mission Failed'}
        >
          {/* Classic GTA Full-Viewport-Width Horizontal Transition Band */}
          <motion.div
            initial={{ scaleY: 0.84, opacity: 0 }}
            animate={{ scaleY: 1, opacity: 1 }}
            exit={{ scaleY: 0.9, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className={`w-full bg-black/88 border-y-2 py-7 sm:py-9 px-5 shadow-[0_20px_60px_rgba(0,0,0,0.92)] ${
              isPassed ? 'border-[#facc15]' : 'border-[#e13b3b]'
            }`}
          >
            <div className="mx-auto w-full max-w-[540px]">
              {/* Top Contract Tag */}
              <div className="flex items-center justify-center gap-2 text-xs font-display font-extrabold tracking-[0.22em] uppercase text-zinc-300">
                {isPassed ? (
                  <CheckCircle2 className="w-4 h-4 text-[#facc15]" />
                ) : (
                  <XCircle className="w-4 h-4 text-[#e13b3b]" />
                )}
                <span>{result.missionLabel}</span>
              </div>

              {/* Iconic GTA Giant Outlined Headline */}
              <motion.h2
                initial={{ y: -12, scale: 1.06, opacity: 0 }}
                animate={{ y: 0, scale: 1, opacity: 1 }}
                transition={{ duration: 0.3, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                className={`mt-1 text-center gta-banner-title text-6xl sm:text-7xl uppercase leading-none tracking-wider ${
                  isPassed ? 'text-[#facc15]' : 'text-[#e13b3b]'
                }`}
              >
                {isPassed ? 'MISSION PASSED' : 'MISSION FAILED'}
              </motion.h2>

              {/* Concise Summary / Failure Reason */}
              <p className="mt-2 text-center font-display text-sm sm:text-base font-bold tracking-[0.12em] uppercase text-zinc-100 gta-subtitle">
                {result.reason}
              </p>

              {/* Classic GTA Online Scorecard Breakdown Panel */}
              <div className="mt-5 gta-panel-frame bg-[#080a0f] divide-y divide-white/12">
                {/* Cash Earned Row */}
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 font-display text-sm font-extrabold tracking-[0.14em] uppercase text-zinc-200">
                    <DollarSign className="w-4 h-4 text-[#57a65a]" />
                    <span>CASH EARNED</span>
                  </div>
                  <div className="text-right">
                    <div className="gta-cash-stroke text-2xl sm:text-3xl leading-none text-[#57a65a]">
                      +${result.cashEarned.toLocaleString('en-US')}
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-[10px] text-zinc-400">
                      BANK ${totalCash.toLocaleString('en-US')}
                    </div>
                  </div>
                </div>

                {/* RP (Score) Gained Row + GTA Blue Rank Bar */}
                <div className="px-4 py-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2 font-display text-sm font-extrabold tracking-[0.14em] uppercase text-zinc-200">
                      <Award className="w-4 h-4 text-[#38bdf8]" />
                      <span>RP GAINED</span>
                    </div>
                    <div className="text-right">
                      <span className="font-gta text-2xl sm:text-3xl leading-none text-[#38bdf8] tracking-wide">
                        +{result.rpGained.toLocaleString('en-US')} RP
                      </span>
                    </div>
                  </div>

                  {/* Classic GTA Online Blue RP Rank Progress Bar */}
                  <div className="mt-2.5">
                    <div className="flex items-center justify-between text-[10px] font-mono-tabular text-zinc-300 mb-1">
                      <span className="font-bold text-[#38bdf8]">RANK {rankInfo.rank}</span>
                      <span>
                        {totalRp.toLocaleString('en-US')} RP · {rankInfo.rpToNext.toLocaleString('en-US')} TO RANK{' '}
                        {rankInfo.rank + 1}
                      </span>
                    </div>
                    <div className="h-[7px] w-full bg-[#102232] overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${rankInfo.progressPct}%` }}
                        transition={{ duration: 0.55, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
                        className="h-full bg-[#38bdf8]"
                      />
                    </div>
                  </div>
                </div>

                {/* Objective & Bonus Summary Strip */}
                <div className="px-4 py-2.5 bg-black/75 flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                  <span className="text-zinc-300">{result.progressText}</span>
                  <div className="flex items-center gap-3">
                    {result.timeRemaining !== null && isPassed && (
                      <span className="text-zinc-300">TIME LEFT {result.timeRemaining}s</span>
                    )}
                    {result.bonusNote && (
                      <span className="font-bold text-[#facc15] uppercase">{result.bonusNote}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* GTA Sharp White-Inverted Action Controls */}
              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onContinue}
                  className={`px-5 py-2.5 font-gta text-xl tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap ${
                    isPassed
                      ? 'bg-[#facc15] hover:bg-white text-black'
                      : 'bg-white hover:bg-[#facc15] text-black'
                  }`}
                >
                  {wasWasted ? 'RESPAWN FREE ROAM [ENTER]' : 'CONTINUE [ENTER]'}
                </button>

                <button
                  type="button"
                  onClick={onRetry}
                  className="gta-menu-row border border-white/25 inline-flex items-center justify-center gap-2 px-5 py-2.5 font-display text-sm font-extrabold tracking-[0.14em] uppercase cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  REPLAY MISSION [R]
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
