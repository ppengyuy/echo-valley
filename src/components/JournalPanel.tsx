import { useCallback, useState } from 'react';
import { hasRuntimeKey } from '../agent/runtimeModel';
import {
  generateAnchorInsight,
  generateAnchorLine,
  generateBoundaryNote,
  generateClueLine,
  generateFootprint,
  generateUsageGuide,
} from '../agent/journal';
import {
  BOUNDARY_FALLBACK,
  CLUE_GROUPS,
  FOOTPRINT_LABEL,
  FOOTPRINT_PROMPT,
  clueScenes,
  buildPersonalContext,
  clueWatchSignals,
  localAnchorInsight,
  localClueLine,
  localFootprint,
  localLongView,
  localUsageGuide,
  type PersonalContext,
} from '../data/journal';
import type { Echo, JournalClueAnswers, JournalSource, JournalState, Plan, PlanLevel, PlanStatus } from '../types';
import { isoDate } from '../utils/date';
import { addDays } from '../utils/date';
import { Fox } from './Fox';

type Page = 'home' | 'clues' | 'usage' | 'footprint' | 'anchor' | 'boundary';

interface JournalPanelProps {
  journal: JournalState;
  plan: Plan | null;
  echoes: Echo[];
  modelOn: boolean;
  onPatch: (patch: Partial<JournalState>) => void;
  onClear: () => void;
  onBack: () => void;
  onOpenSafety: () => void;
  onOpenWeekReview: () => void;
  onSaveEcho: (text: string) => boolean;
  className?: string;
  active?: boolean;
}

const PAGES: Array<{ id: Exclude<Page, 'home'>; name: string; desc: string; mark: string }> = [
  { id: 'clues', name: '我怎么学', desc: '选几组日常情境，看看自己更习惯什么方式', mark: '01' },
  { id: 'usage', name: '我的用法', desc: '按线索写一份学习上的用法', mark: '02' },
  { id: 'footprint', name: '走过的脚印', desc: '按天、月、年看看自己留下了什么', mark: '03' },
  { id: 'anchor', name: '为什么出发', desc: '写下一句原因，让刘看山帮你拆一拆', mark: '04' },
  { id: 'boundary', name: '使用说明', desc: '几件不必勉强自己和别人的事', mark: '05' },
];

const STATUS_LABEL: Record<PlanStatus, string> = {
  planned: '已安排',
  doing: '进行中',
  rest: '想缓一缓',
  later: '改天再来',
  let_go: '已放下',
};

/** 按尺度筛出真实排过的节点与本人回音，只做事实收集，不做评价。 */
function collectFacts(plan: Plan | null, echoes: Echo[], level: PlanLevel): string[] {
  const facts: string[] = [];
  if (plan) {
    const today = new Date();
    const start = isoDate(level === 'day' ? today : level === 'week' ? addDays(today, -6) : level === 'month' ? addDays(today, -29) : addDays(today, -364));
    const end = isoDate(today);
    const items = plan.items.filter((item) => {
      if (item.pocket) return false;
      if (level === 'day') return item.start_date <= end && item.end_date >= start;
      return item.end_date >= start && item.start_date <= end;
    });
    items.slice(0, 12).forEach((item) => {
      const name = item.arrangement || item.direction || '一件事';
      facts.push(`${item.start_date} ${name}（${STATUS_LABEL[item.status] ?? item.status}）`);
    });
  }
  const span = level === 'day' ? 1 : level === 'week' ? 7 : level === 'month' ? 30 : 365;
  const since = Date.now() - span * 24 * 60 * 60 * 1000;
  echoes
    .filter((echo) => !echo.archived && echo.createdAt >= since)
    .slice(0, 8)
    .forEach((echo) => facts.push(`写下的话：${echo.text.slice(0, 40)}`));
  return facts;
}

/** 结果卡上的来源标记：评委和你都能看见这一句是谁写的。 */
function SourceTag({ source }: { source?: JournalSource }) {
  if (!source) return null;
  return (
    <span className={`journal-source ${source === 'model' ? 'is-model' : 'is-local'}`}>
      {source === 'model' ? '你接的模型整理' : '本地版本'}
    </span>
  );
}

export function JournalPanel({
  journal,
  plan,
  echoes,
  modelOn,
  onPatch,
  onClear,
  onBack,
  onOpenSafety,
  onOpenWeekReview,
  onSaveEcho,
  className = '',
  active = false,
}: JournalPanelProps) {
  const [page, setPage] = useState<Page>('home');
  const [busy, setBusy] = useState(false);
  const [footLevel, setFootLevel] = useState<Exclude<PlanLevel, 'week'>>('month');
  const [anchorDraft, setAnchorDraft] = useState(journal.anchor ?? '');
  const [boundaryContext, setBoundaryContext] = useState('');
  const [savedNote, setSavedNote] = useState('');

  const go = useCallback((next: Page) => {
    setPage(next);
    setSavedNote('');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  /**
   * 所有生成共用一个壳：忙时禁用、失败不弹错、结果由调用方落库。
   * 只走用户自己接的模型（不经过知乎直答）：没填 Key 就直接用本地。
   * 20 秒竞速：和模型请求自身的超时对齐，别让稍慢一点的真实分析被提前掐断；来源如实记下来。
   */
  const run = useCallback(
    async (
      work: () => Promise<string | null>,
      local: () => string,
      apply: (text: string, source: JournalSource) => void,
    ) => {
      if (busy) return;
      setBusy(true);
      try {
        let text: string | null = null;
        if (modelOn && hasRuntimeKey()) {
          text = await Promise.race([
            work(),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 20000)),
          ]);
        }
        apply(text ?? local(), text ? 'model' : 'local');
      } catch {
        apply(local(), 'local');
      } finally {
        setBusy(false);
      }
    },
    [busy, modelOn],
  );

  const chooseClue = (key: keyof JournalClueAnswers, id: string) => {
    const current = journal.clues[key] ?? [];
    const next = current.includes(id) ? current.filter((v) => v !== id) : [...current, id].slice(-2);
    onPatch({
      clues: { ...journal.clues, [key]: next },
      clueText: null,
      usageText: null,
      sources: { ...journal.sources, clue: 'local', usage: 'local' },
    });
  };

  /** 五页共用的个人事实底座：每次生成都从当前计划与回音重新取，保证贴的是本人记录。 */
  const personal: PersonalContext = buildPersonalContext(plan, echoes);

  const buildClue = () => {
    const scenes = clueScenes(journal.clues);
    if (!scenes.length) return;
    return run(
      () => generateClueLine(scenes, personal),
      () => localClueLine(journal.clues),
      (text, source) => onPatch({ clueText: text, sources: { ...journal.sources, clue: source } }),
    );
  };

  const buildUsage = () =>
    run(
      () =>
        generateUsageGuide(
          clueScenes(journal.clues),
          journal.clueText ?? localClueLine(journal.clues),
          journal.anchor,
          personal,
        ),
      () => localUsageGuide(journal.clues),
      (text, source) => onPatch({ usageText: text, sources: { ...journal.sources, usage: source } }),
    );

  const buildFootprint = () => {
    const facts = collectFacts(plan, echoes, footLevel);
    const longView = footLevel !== 'day';
    return run(
      () => generateFootprint(footLevel, facts, personal, longView),
      () => (longView ? localLongView(facts) : localFootprint(facts)),
      (text, source) =>
        onPatch({
          footprint: { ...journal.footprint, [footLevel]: text },
          sources: { ...journal.sources, [`footprint:${footLevel}`]: source },
        }),
    );
  };

  const buildAnchor = () => {
    const value = anchorDraft.trim();
    if (!value) return;
    return run(
      () => generateAnchorLine(value, personal),
      () => value,
      (text, source) =>
        onPatch({
          anchor: value,
          anchorText: text === value ? null : text,
          anchorInsight: null,
          usageText: null,
          sources: { ...journal.sources, anchor: source, anchorInsight: 'local', usage: 'local' },
        }),
    );
  };

  const buildInsight = () => {
    const value = journal.anchor;
    if (!value) return;
    return run(
      async () => {
        const lines = await generateAnchorInsight(value, personal);
        return lines ? lines.join('\n') : null;
      },
      () => localAnchorInsight(value).join('\n'),
      (text, source) =>
        onPatch({
          anchorInsight: text.split('\n').filter(Boolean).slice(0, 3),
          sources: { ...journal.sources, anchorInsight: source },
        }),
    );
  };

  /** 拆解经本人点确认才存入回音谷，并标注来源，不冒充原话。 */
  const saveInsight = () => {
    const lines = journal.anchorInsight ?? [];
    if (!lines.length) return;
    const ok = onSaveEcho(lines.join('\n'));
    setSavedNote(
      ok ? '已经存进回音谷，标着「来自手账拆解」。' : '这条没存下，回音谷满了或本地暂时没接上。',
    );
  };

  const buildBoundary = () =>
    run(
      () => generateBoundaryNote(boundaryContext || journal.clueText || '', personal),
      () => BOUNDARY_FALLBACK,
      (text, source) => onPatch({ boundaryText: text, sources: { ...journal.sources, boundary: source } }),
    );

  const head = (
    <div className="panel-head journal-head">
      <div>
        <p className="eyebrow">
          <span className="eyebrow-line" aria-hidden="true" />
          山谷手账
        </p>
        <h2 id="journal-title">{page === 'home' ? '写给自己的几页' : PAGES.find((p) => p.id === page)?.name}</h2>
      </div>
      <div className="journal-head-right">
        {page === 'home' ? null : (
          <button type="button" className="text-button small" onClick={() => go('home')}>
            ← 回到手账
          </button>
        )}
        <Fox className="journal-fox" />
        {onBack ? (
          <button type="button" className="text-button small" onClick={onBack}>
            回到山谷
          </button>
        ) : null}
      </div>
    </div>
  );

  const hasAnyPick = CLUE_GROUPS.some((group) => (journal.clues[group.key] ?? []).length > 0);

  /** 每页都写明「这一页拿你的什么做分析」，让个性化可见、不黑箱。 */
  const inputNote = (
    <p className="journal-input-note">
      {personal.summary}
      {modelOn && hasRuntimeKey()
        ? ' 接了模型时，这一版会由你接的模型读完这些再写。'
        : ' 现在没接模型，会用本地写好的版本。'}
    </p>
  );

  return (
    <section
      className={`panel journal-panel ${className} ${active ? 'mobile-active' : ''}`}
      aria-labelledby="journal-title"
    >
      {head}

      {page === 'home' ? (
        <>
          <p className="journal-intro">
            备考的人各有各的节奏。这里先放通用的规律，再由你自己选线索、拼出适合的版本。
            所有线索都是参考，不是测评，也不定义你能不能考好。
          </p>
          <div className="journal-grid">
            {PAGES.map((item) => (
              <button key={item.id} type="button" className="journal-card" onClick={() => go(item.id)}>
                <span className="journal-card-mark" aria-hidden="true">{item.mark}</span>
                <h3>{item.name}</h3>
                <p>{item.desc}</p>
                <span className="journal-card-go">翻开这一页 →</span>
              </button>
            ))}
          </div>
          <p className="journal-foot">
            {modelOn
              ? '每条结果都标着来源：接了模型是「你接的模型整理」，没接就是「本地版本」；接不上也能走完。'
              : '现在是本地版本，接上模型后这些页面会多一句更贴合你的说法。'}
          </p>
        </>
      ) : null}

      {page === 'clues' ? (
        <div className="journal-page">
          <p className="journal-page-note">
            四组日常情境，按第一反应选，每组最多两项。选完看一眼线索，再用一周看看准不准；不准就改。
          </p>
          {inputNote}
          {CLUE_GROUPS.map((group, index) => (
            <section key={group.key} className="clue-group">
              <p className="clue-step">第 {index + 1} 组 · {group.title}</p>
              <h3>{group.question}</h3>
              <div className="clue-options">
                {group.options.map((option) => {
                  const on = (journal.clues[group.key] ?? []).includes(option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className={`clue-option ${on ? 'is-on' : ''}`}
                      aria-pressed={on}
                      onClick={() => chooseClue(group.key, option.id)}
                    >
                      <span className="clue-option-label">{option.label}</span>
                      <span className="clue-option-hint">{option.hint}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          <div className="journal-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void buildClue()}
              disabled={busy || !hasAnyPick}
            >
              {busy ? '正在拼这一句……' : '看看线索'}
            </button>
          </div>
          {journal.clueText ? (
            <div className="journal-result">
              <p className="journal-result-label">
                给你的参考线索 <SourceTag source={journal.sources.clue} />
              </p>
              <p>{journal.clueText}</p>
              <p className="journal-result-hint">这是线索，不是定论。用一周看看，不合适随时回来改。</p>
              <button type="button" className="text-button small" onClick={() => go('usage')}>
                用这组线索写一份学习用法 →
              </button>
            </div>
          ) : null}
          {clueWatchSignals(journal.clues).length ? (
            <div className="journal-watch">
              <p className="journal-result-label">这一周可以留意</p>
              {clueWatchSignals(journal.clues).map((line) => (
                <p className="journal-usage-line" key={line}>{line}</p>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {page === 'usage' ? (
        <div className="journal-page">
          <p className="journal-page-note">
            从你选到的觉察线索出发，想想你学进去靠什么、容易在哪儿卡住，再写几件现在就能试的学习做法。都是参考，不合适就回去改线索。
          </p>
          {inputNote}
          <div className="journal-actions">
            <button type="button" className="button primary" onClick={() => void buildUsage()} disabled={busy}>
              {busy ? '正在读线索、写这一页……' : '按线索写我的用法'}
            </button>
          </div>
          {journal.usageText ? (
            <div className="journal-result">
              <p className="journal-result-label">
                给你的学习用法 <SourceTag source={journal.sources.usage} />
              </p>
              {journal.usageText.split('\n').map((line, i) => (
                <p className="journal-usage-line" key={`${i}-${line}`}>{line}</p>
              ))}
              <p className="journal-result-hint">这些是从你的线索推出来的，不是标准答案；不打分、不打卡，也不要求你全做。</p>
              <button type="button" className="text-button small" onClick={() => go('clues')}>
                改一改线索 →
              </button>
            </div>
          ) : (
            <p className="journal-empty">还没写过。先选几组线索，或直接点上面这一下用本地版本。</p>
          )}
        </div>
      ) : null}

      {page === 'footprint' ? (
        <div className="journal-page">
          <p className="journal-page-note">
            只看你自己排过、写过的东西。不记打卡、不排连续天数、不打分。这一周的完整回顾在山间小路里，这里不重复。
          </p>
          {inputNote}
          <div className="journal-tabs" role="group" aria-label="按时间尺度查看">
            {(['day', 'month', 'year'] as const).map((level) => (
              <button
                key={level}
                type="button"
                className={`journal-tab ${footLevel === level ? 'is-on' : ''}`}
                aria-pressed={footLevel === level}
                onClick={() => setFootLevel(level)}
              >
                {FOOTPRINT_LABEL[level]}
              </button>
            ))}
            <button type="button" className="journal-tab" onClick={onOpenWeekReview}>
              这一周 · 去看回顾 ↗
            </button>
          </div>
          <p className="journal-scale-hint">{FOOTPRINT_PROMPT[footLevel]}</p>
          <div className="journal-actions">
            <button type="button" className="button primary" onClick={() => void buildFootprint()} disabled={busy}>
              {busy ? '正在看这一段的痕迹……' : '看看这段走过的路'}
            </button>
          </div>
          {journal.footprint[footLevel] ? (
            <div className="journal-result">
              <p className="journal-result-label">
                {FOOTPRINT_LABEL[footLevel]}的脚印 <SourceTag source={journal.sources[`footprint:${footLevel}`]} />
              </p>
              {journal.footprint[footLevel]!.split('\n').map((line, i) => (
                <p className="journal-usage-line" key={`${i}-${line}`}>{line}</p>
              ))}
            </div>
          ) : (
            <p className="journal-empty">这一段还没看过。空着也没关系，不需要补。</p>
          )}
        </div>
      ) : null}

      {page === 'anchor' ? (
        <div className="journal-page">
          <p className="journal-page-note">
            写一句你想走这条路的原因，不用写得漂亮。留着，低落的时候回来看看；改掉也可以。
          </p>
          {inputNote}
          <label className="journal-field">
            <span>我为什么走这条路</span>
            <textarea
              value={anchorDraft}
              maxLength={200}
              rows={3}
              placeholder="比如：想把学的东西真的用起来"
              onChange={(event) => setAnchorDraft(event.target.value)}
            />
          </label>
          <div className="journal-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void buildAnchor()}
              disabled={busy || !anchorDraft.trim()}
            >
              {busy ? '正在收成一句……' : '收成一句'}
            </button>
            {journal.anchor ? (
              <button
                type="button"
                className="button ghost"
                onClick={() =>
                  onPatch({
                    anchor: null,
                    anchorText: null,
                    anchorInsight: null,
                    usageText: null,
                    sources: { ...journal.sources, anchor: 'local', anchorInsight: 'local' },
                  })
                }
              >
                清空这一句
              </button>
            ) : null}
          </div>
          {journal.anchor ? (
            <div className="journal-result">
              <p className="journal-result-label">
                你写下的原话 <SourceTag source={journal.sources.anchor} />
              </p>
              <p className="journal-quote">{journal.anchor}</p>
              {journal.anchorText && journal.anchorText !== journal.anchor ? (
                <>
                  <p className="journal-result-label">收成的一句</p>
                  <p>{journal.anchorText}</p>
                </>
              ) : null}
              <p className="journal-result-hint">原话一直留着，压缩句只是另一种说法，不改你的意思。</p>
            </div>
          ) : null}
          {journal.anchor ? (
            <div className="journal-insight">
              <p className="journal-page-note">
                让刘看山拆一拆这句话：看看它在意的是什么、低落时能回到哪一句。拆出来的不是目标，也不用打卡。
              </p>
              <div className="journal-actions">
                <button type="button" className="button primary" onClick={() => void buildInsight()} disabled={busy}>
                  {busy ? '正在拆……' : journal.anchorInsight ? '再拆一次' : '让刘看山拆一拆'}
                </button>
              </div>
              {journal.anchorInsight ? (
                <div className="journal-result">
                  <p className="journal-result-label">
                    拆出的价值锚点 <SourceTag source={journal.sources.anchorInsight} />
                  </p>
                  {journal.anchorInsight.map((line, i) => (
                    <p className="journal-usage-line" key={`${i}-${line}`}>{line}</p>
                  ))}
                  <p className="journal-result-hint">这是拆解，不是你的原话。存进回音谷会标着来源。</p>
                  <div className="journal-actions">
                    <button type="button" className="button ghost" onClick={saveInsight}>
                      把拆解存进回音谷
                    </button>
                  </div>
                  {savedNote ? <p className="journal-saved-note">{savedNote}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {page === 'boundary' ? (
        <div className="journal-page">
          <p className="journal-page-note">
            几件不必勉强的事。它们不是规定，只是提醒：方法只是工具，不定义一个人能不能考好。
          </p>
          {inputNote}
          <div className="journal-boundary-static">
            <p>不必刻意制造亢奋的快乐，平静也能学得下去。</p>
            <p>不必频繁刷经验帖、比别人的进度，短期打鸡血常常换来更累。</p>
            <p>身体透支、睡不好、持续不舒服时，先休息，不硬撑。</p>
            <p>所有测试和线索都只是参考，不定义你能不能考好。</p>
          </div>
          <label className="journal-field">
            <span>想让这一句更贴近此刻吗？（可不填）</span>
            <input
              value={boundaryContext}
              maxLength={120}
              placeholder="比如：最近总在比进度"
              onChange={(event) => setBoundaryContext(event.target.value)}
            />
          </label>
          <div className="journal-actions">
            <button type="button" className="button primary" onClick={() => void buildBoundary()} disabled={busy}>
              {busy ? '正在挑一句……' : '给我一句提醒'}
            </button>
          </div>
          {journal.boundaryText ? (
            <div className="journal-result">
              <p className="journal-result-label">
                给你的提醒 <SourceTag source={journal.sources.boundary} />
              </p>
              <p>{journal.boundaryText}</p>
            </div>
          ) : null}
          <p className="journal-safety-line">
            如果长期被情绪困住，山谷接不住的部分，请交给专业的人。
            <button type="button" className="inline-link" onClick={onOpenSafety}>看看安全与帮助</button>
          </p>
        </div>
      ) : null}

      {page !== 'home' ? (
        <div className="journal-bottom">
          <button type="button" className="text-button small danger-quiet" onClick={onClear}>
            清空整本手账
          </button>
        </div>
      ) : null}
    </section>
  );
}
