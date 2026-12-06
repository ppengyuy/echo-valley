import { useState } from 'react';
import { CALM_CATEGORIES, CALM_FAQ, CALM_SCIENCE, EXERCISES, type ExerciseDef } from '../exercises';
import type { MoodKind } from '../types';
import { Fox } from './Fox';
import { LightReadingModal } from './LightReading';
import SplitText from '../motion/SplitText.jsx';
import JellyRadio from '../motion/JellyRadio.jsx';

interface CalmPanelProps {
  onOpenSettings: () => void;
  onOpenSafety: () => void;
  onStart: (exercise: ExerciseDef) => void;
  /** 宽屏没有底部 Tab，这里留一条回山路的门。 */
  onBack?: () => void;
  /** 最近一条回音的情绪：只用来先递一个可能合适的练习，不做判断。 */
  mood?: MoodKind | null;
}

/** 情绪到练习的对应：只挑一个先递过去，其余照常可以自己翻。 */
const MOOD_LABEL: Record<MoodKind, string> = {
  anxious: '紧绷',
  tired: '疲惫',
  calm: '平稳',
  good: '还好',
  light: '轻快',
  proud: '有成就感',
};

const MOOD_PICK: Record<MoodKind, { id: string; why: string }> = {
  anxious: { id: 'breath', why: '心跳快的时候，先把呼气拉长一点' },
  tired: { id: 'pmr', why: '累到不想动的时候，让身体先松下来' },
  calm: { id: 'grounding', why: '平稳的时候，正好把注意力放回身边' },
  good: { id: 'tiny', why: '状态还行，就做一件很小的实事' },
  light: { id: 'schulte', why: '轻快的时候，玩一个不费劲的专注小游戏' },
  proud: { id: 'tiny', why: '有成就感的时候，顺手再推一小步' },
};

/**
 * 🧘 静一下心：自助身心调节工具箱。
 * 这里没有打卡、没有连续奖励、不记录打开过哪个练习。
 */
export function CalmPanel({ onOpenSettings, onOpenSafety, onStart, onBack, mood = null }: CalmPanelProps) {
  const [filter, setFilter] = useState<(typeof CALM_CATEGORIES)[number]>('全部');
  const [readingOpen, setReadingOpen] = useState(false);
  const visible = filter === '全部' ? EXERCISES : EXERCISES.filter((item) => item.cat === filter);
  const pick = mood ? MOOD_PICK[mood] : null;
  const picked = pick ? EXERCISES.find((item) => item.id === pick.id) : undefined;

  return (
    <section className="panel calm-panel" aria-labelledby="calm-title">
      <div className="panel-head calm-head">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-line" aria-hidden="true" />
            静一下心
          </p>
          <SplitText
            id="calm-title"
            tag="h2"
            text="帮你的身心回到平缓的状态"
            splitType="chars"
            effect="rise"
            trigger="load"
            duration={1.5}
            delay={55}
            className="calm-title-split"
          />
        </div>
        <div className="calm-head-right">
          {onBack ? (
            <button type="button" className="text-button small" onClick={onBack}>
              ← 回到山谷
            </button>
          ) : null}
          <Fox className="calm-fox" />
          <button type="button" className="text-button small" onClick={onOpenSettings}>
            设置
          </button>
        </div>
      </div>

      <p className="calm-intro">
        安静、低压力。这里没有「你必须变好」的要求，刘看山只在旁边蹲着，不打扰你。
      </p>

      <div className="calm-warning">
        <p>
          本工具为自助调节练习，无法替代专业心理帮助。如果感觉难以承受，请查看
          <button type="button" className="inline-link" onClick={onOpenSafety}>
            【安全与帮助】
          </button>
          。
        </p>
      </div>

      {picked && pick ? (
        <div className="calm-pick">
          <p className="calm-pick-note">
            最近一条回音是「{MOOD_LABEL[mood!]}」，{pick.why}。不合适就往下自己翻，这里不替你定。
          </p>
          <button type="button" className="calm-pick-go" onClick={() => onStart(picked)}>
            先试「{picked.name}」
          </button>
        </div>
      ) : null}

      {/* 最显眼的一张：不想学、也刷不动手机的时候，先来翻一页闲书。 */}
      <article className="calm-lead-card">
        <div className="calm-lead-copy">
          <span className="calm-card-cat">不想学的时候</span>
          <h3>翻一页闲书</h3>
          <p>不用学，也不用硬刷手机。读一小段，就只是歇一会儿。</p>
        </div>
        <button type="button" className="calm-lead-go" onClick={() => setReadingOpen(true)}>
          📖 翻一页
        </button>
      </article>

      <div className="calm-filters">
        <JellyRadio          items={CALM_CATEGORIES}
          value={filter}
          onChange={(next: any) => setFilter(next as (typeof CALM_CATEGORIES)[number])}
          size="sm"
          ariaLabel="按感受筛选练习"
          swell={0.08}
          gap={6}
        />
      </div>

      <div className="calm-grid">
        {visible.map((item) => (
          <article key={item.id} className="calm-card">
            <span className="calm-card-cat">{item.cat}</span>
            <h3>{item.name}</h3>
            <p>{item.desc}</p>
            <button type="button" className="calm-card-go" onClick={() => onStart(item)}>
              ▶️ 开始练习
            </button>
          </article>
        ))}
      </div>

      {!visible.length ? <p className="calm-empty">这一类暂时没有练习，换个标签看看。</p> : null}

      <LightReadingModal open={readingOpen} onClose={() => setReadingOpen(false)} />

      <section className="calm-section" aria-labelledby="calm-science-title">
        <p className="eyebrow">
          <span className="eyebrow-line" aria-hidden="true" />
          为什么这些练习有用
        </p>
        <h2 id="calm-science-title">科学依据</h2>
        {CALM_SCIENCE.map((block) => (
          <div key={block.title} className="calm-science-block">
            <h3>{block.title}</h3>
            {block.body ? <p>{block.body}</p> : null}
            {block.list ? (
              <ul>
                {block.list.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
      </section>

      <section className="calm-section" aria-labelledby="calm-faq-title">
        <p className="eyebrow">
          <span className="eyebrow-line" aria-hidden="true" />
          常见问题
        </p>
        <h2 id="calm-faq-title">你可能想问的</h2>
        {CALM_FAQ.map((item) => (
          <details key={item.q} className="calm-faq">
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </section>

      <section className="calm-safety" aria-labelledby="calm-safety-title">
        <h2 id="calm-safety-title">🚨 什么时候该寻求专业帮助</h2>
        <ul>
          <li>焦虑、低落或睡眠问题几乎每天出现，并持续超过两周；</li>
          <li>明显影响工作、学习、社交或日常自理；</li>
          <li>出现惊恐发作、强烈的回避行为，或反复有伤害自己的念头。</li>
        </ul>
        <button type="button" className="button primary" onClick={onOpenSafety}>
          打开安全与帮助页面
        </button>
      </section>

      <p className="calm-foot">
        本工具全部为自助心理调节练习，不是心理治疗。如果长期陷入痛苦，请一定寻求专业人员帮助。
      </p>
    </section>
  );
}
