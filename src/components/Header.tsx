import { useSyncExternalStore } from 'react';
import { COPY } from '../copy';
import { hasRuntimeKey, snapshot, subscribe } from '../agent/runtimeModel';
import type { Season } from '../types';
import { Fox } from './Fox';
import { MusicPlayer } from './MusicPlayer';
import WarmTooltip from '../motion/WarmTooltip.jsx';

interface HeaderProps {
  season: Season;
  onSeason: (season: Season) => void;
  reduced: boolean;
  onReduced: (value: boolean) => void;
  onRehearsal: () => void;
  onModelSettings: () => void;
}

const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export function Header({
  season,
  onSeason,
  reduced,
  onReduced,
  onRehearsal,
  onModelSettings,
}: HeaderProps) {
  useSyncExternalStore(subscribe, snapshot, () => 'off');
  const modelOn = hasRuntimeKey();

  return (
    <header className="topbar">
      <div className="brand">
        <Fox className="brand-fox" />
        <div className="brand-text">
          <h1>
            {COPY.brandShort}
            <span className="brand-divider">｜</span>
            <span className="brand-sub">{COPY.brandSub}</span>
          </h1>
          <p>{COPY.cardSub}</p>
        </div>
      </div>

      <div className="top-actions">
        <WarmTooltip content="换一种天色" side="bottom">
          <div className="season-switch" role="group" aria-label={COPY.seasonLabel}>
            {SEASONS.map((item) => (
              <button
                key={item}
                type="button"
                className={`season-dot ${season === item ? 'is-on' : ''}`}
                aria-pressed={season === item}
                aria-label={`${COPY.seasonLabel}：${COPY.season[item]}`}
                onClick={() => onSeason(item)}
              >
                {COPY.season[item]}
              </button>
            ))}
          </div>
        </WarmTooltip>

        {/* 接入模型是一级功能：与季节设置并列，不再藏在「更多」里。 */}
        <WarmTooltip content="DeepSeek / 千问 / GLM / 豆包 / 混元：选模型、填 Key 就能接" side="bottom">
          <button
            type="button"
            className={`season-model-button ${modelOn ? 'is-on' : ''}`}
            onClick={onModelSettings}
            aria-label={modelOn ? COPY.modelButtonOn : COPY.modelButton}
          >
            <span className="season-model-spark" aria-hidden="true">✦</span>
            <span>{modelOn ? COPY.modelButtonOn : COPY.modelButton}</span>
          </button>
        </WarmTooltip>

        <MusicPlayer />

        {/* 主要去处与设置都在左侧导航，顶部只留季节、模型、声音和次要工具 */}
        <details className="more-tools">
          <summary aria-label="更多设置与说明">更多</summary>
          <div className="more-tools-card">
            <label className="more-item">
              <span className="more-item-title">{COPY.motionToggle}</span>
              <span className="more-item-desc">让山雾与打字慢下来</span>
              <input
                type="checkbox"
                checked={reduced}
                aria-label={COPY.motionToggle}
                onChange={(event) => onReduced(event.target.checked)}
              />
            </label>
            <button type="button" className="more-item" onClick={onRehearsal}>
              <span className="more-item-title">{COPY.rehearsal}</span>
              <span className="more-item-desc">路演用的假数据</span>
            </button>
            <div className="more-item more-item-static">
              <span className="more-item-title">{COPY.boundaryMore}</span>
              <p className="more-item-desc more-boundary">{COPY.boundaryLong}</p>
              <p className="more-item-desc">{COPY.sessionNote}</p>
            </div>
          </div>
        </details>
      </div>
    </header>
  );
}
