import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COPY, CSV_USAGE_TXT, FOOTER_SHORT } from './copy';
import { respond } from './agent/engine';
import { findRelated } from './agent/relate';
import { pickSimilar } from './agent/recall';
import { generateWithLlm, llmConfigured } from './agent/llm';
import { consumeOAuthCallback } from './agent/zhihuOpen';
import { demoEchoes, demoPlan, demoStones } from './data/demo';
import { syncSummaries } from './plan/edit';
import { buildCsv } from './export/csv';
import { buildExcel } from './export/excel';
import { downloadBlob, downloadText } from './export/download';
import { downloadEchoCard } from './export/excerpt';
import { buildPlanText } from './export/textPlan';
import { useValley } from './store';
import type { Echo, EchoOffer, MirrorStage, Plan, PlanItem, Stone, WeatherKind } from './types';
import { fileStamp, uid } from './utils/date';
import { addDays, isoDate } from './utils/date';
import { echoTimeLabel } from './utils/date';
import { ackNotice, applyBackup, buildBackup, hasAckedNotice, hasSeenTour, markTourSeen, parseBackup } from './persist';
import { DRAFT_PREFIX, type ExerciseDef } from './exercises';
import { FirstRunNotice } from './components/FirstRunNotice';
import { TourGuide, type TourStep } from './components/TourGuide';
import type { EchoDraft } from './components/EchoComposer';
import type { EchoSection } from './components/EchoList';
import { Header } from './components/Header';
import { Modal } from './components/Modal';
import { PathPanel } from './components/PathPanel';
import { PrintSheets } from './components/PrintSheets';
import { Sky } from './components/Sky';
import { Toasts } from './components/Toasts';
import { ValleyPanel } from './components/ValleyPanel';
import type { QuietMode } from './components/QuietCompanion';
import type { CompanionMode } from './components/CompanionModal';
import { Ambience } from './components/Ambience';
import { FALLBACKS } from './data/fallbacks';
import { detectFallback } from './data/fallbacks';
import { useIdle } from './utils/useIdle';
import { setUserReduced } from './motion/gate';

/**
 * 首屏只需要山谷和山间小路。静一下心、各类弹层、碎纸动画都在点开时才拉代码，
 * 免得微信弱网下一上来先下完整个应用。
 */
const CalmPanel = lazy(() => import('./components/CalmPanel').then((m) => ({ default: m.CalmPanel })));
const StoneGather = lazy(() =>
  import('./components/StoneGather').then((m) => ({ default: m.StoneGather })),
);
const CompareView = lazy(() => import('./components/CompareView').then((m) => ({ default: m.CompareView })));
const EchoModal = lazy(() => import('./components/EchoModal').then((m) => ({ default: m.EchoModal })));
const ExerciseModal = lazy(() => import('./components/ExerciseModal').then((m) => ({ default: m.ExerciseModal })));
const ModelSettingsModal = lazy(() =>
  import('./components/ModelSettingsModal').then((m) => ({ default: m.ModelSettingsModal })),
);
const PickStoneModal = lazy(() => import('./components/PickStoneModal').then((m) => ({ default: m.PickStoneModal })));
const WeekReview = lazy(() => import('./components/WeekReview').then((m) => ({ default: m.WeekReview })));
const EchoThread = lazy(() => import('./components/EchoThread').then((m) => ({ default: m.EchoThread })));
const CompanionModal = lazy(() =>
  import('./components/CompanionModal').then((m) => ({ default: m.CompanionModal })),
);
const PlanWizard = lazy(() => import('./components/PlanWizard').then((m) => ({ default: m.PlanWizard })));
const SafetyModal = lazy(() => import('./components/SafetyModal').then((m) => ({ default: m.SafetyModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const JournalPanel = lazy(() => import('./components/JournalPanel').then((m) => ({ default: m.JournalPanel })));
const Shredder = lazy(() => import('./motion/Shredder.jsx'));

type ConfirmState =
  | { kind: 'delete'; echo: Echo }
  | { kind: 'stone-flow'; stone: Stone }
  | { kind: 'clear' }
  | { kind: 'reset' }
  | null;

type ExportFormat = 'csv' | 'excel' | 'print';

export default function App() {
  const { state, dispatch, mode, switchMode, reload, wipe } = useValley();
  const stateRef = useRef(state);
  const busyRef = useRef(false);
  const replyTimer = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fiveRef = useRef(state.fiveEchoSeed);
  const seededRef = useRef(false);

  const [tab, setTab] = useState<'talk' | 'echoes'>('talk');
  const [echoView, setEchoView] = useState<'active' | 'archive'>('active');
  const [echoSection, setEchoSection] = useState<EchoSection>('echoes');
  const [mobileView, setMobileView] = useState<'valley' | 'path' | 'calm' | 'gather' | 'journal'>('valley');
  /** 练习弹窗、设置页、安全页、练习带过来的回音草稿。 */
  const [exercise, setExercise] = useState<ExerciseDef | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [echoDraft, setEchoDraft] = useState<EchoDraft | null>(null);
  const [firstRunOpen, setFirstRunOpen] = useState(() => !hasAckedNotice());
  /** 新手引导：见过就不再自动弹。 */
  const [tourOpen, setTourOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [echoOpenId, setEchoOpenId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  /** 消散动画：先确认，播完再真正删库。 */
  const [shred, setShred] = useState<{ id: string; text: string; meta: string; run: () => void } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [rehearsalOpen, setRehearsalOpen] = useState(false);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [quietPanelOpen, setQuietPanelOpen] = useState(false);
  const [quietMode, setQuietMode] = useState<QuietMode>('off');
  const [exportError, setExportError] = useState(0);
  const [exportBusy, setExportBusy] = useState(false);
  /** 「听一听」带回的旧回音，只展示原话与时间。 */
  const [relateEcho, setRelateEcho] = useState<Echo | null>(null);
  const [lastFormat, setLastFormat] = useState<ExportFormat>('csv');
  const [ripple, setRipple] = useState<{ text: string; key: number } | null>(null);
  const [fiveShow, setFiveShow] = useState(false);
  const [justSavedId, setJustSavedId] = useState<string | null>(null);
  const [foxDragging, setFoxDragging] = useState(false);
  const [foxWag, setFoxWag] = useState(0);
  // 溪边的石子
  const [pickStoneOpen, setPickStoneOpen] = useState(false);
  const [pickPreset, setPickPreset] = useState<{ text: string; source: string }>({
    text: '',
    source: '',
  });
  const [justPickedId, setJustPickedId] = useState<string | null>(null);
  /** 从输入框点过来的石子：让溪滩直接展开它那一页。 */
  const [stoneFocus, setStoneFocus] = useState<string | null>(null);
  const [weekReviewOpen, setWeekReviewOpen] = useState(false);
  const [echoThreadOpen, setEchoThreadOpen] = useState(false);
  const [stoneDraft, setStoneDraft] = useState<{ text: string; key: number } | null>(null);
  // 山谷帮手：找同类 / 理一理 / 随手接一句
  const [companion, setCompanion] = useState<{ mode: CompanionMode; text: string } | null>(null);
  /** 是否允许模型参考用户自己保存过的回音；默认开，用户可随时关掉。 */
  const [rememberMe, setRememberMe] = useState(true);
  const rememberRef = useRef(true);
  const [weatherKind, setWeatherKind] = useState<WeatherKind | null>(
    () => [...state.messages].reverse().find((message) => message.weather)?.weather?.kind ?? null,
  );
  const skyIdle = useIdle(20000);

  /** 这几天有考试：只切语气，不新增任何动作。 */
  const examSoon = useMemo(() => {
    if (!state.plan) return false;
    const today = isoDate(new Date());
    const limit = isoDate(addDays(new Date(), 7));
    return state.plan.items.some((item) => {
      const text = `${item.arrangement ?? ''}${item.direction ?? ''}`;
      return /考试|模考|模拟考|真题|复试/.test(text) && item.start_date >= today && item.start_date <= limit;
    });
  }, [state.plan]);
  const examSoonRef = useRef(false);
  examSoonRef.current = examSoon;

  /** 好几天没开口：溪边安静放一颗旧石子，点才展开，不推送也不催。 */
  const returnStone = useMemo(() => {
    if (!state.stones.length) return null;
    // 已经开口说过话，就不再递旧石子：回访只在安静打开山谷时出现。
    if (state.messages.length > 1) return null;
    const last = state.echoes.reduce((max, echo) => Math.max(max, echo.createdAt), 0);
    if (last && Date.now() - last < 3 * 24 * 60 * 60 * 1000) return null;
    return [...state.stones].sort((a, b) => a.saved_at - b.saved_at)[0] ?? null;
  }, [state.echoes, state.messages.length, state.stones]);

  const rippleTimer = useRef<number | null>(null);
  const justSavedTimer = useRef<number | null>(null);
  /** 关联提示的延时与自动收起计时器。 */
  const relateTimer = useRef<number | null>(null);
  const relateHideTimer = useRef<number | null>(null);
  /** 最近一次触发危机或边界兜底的时间；高敏感时刻不翻旧回音。 */
  const lastCrisisAt = useRef(0);
  /** 静默态标记，供提示判定读取，避免闭包拿到旧值。 */
  const quietModeRef = useRef<QuietMode>('off');

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // 从知乎授权页回来时带 authorization_code：换成 token 后清掉地址栏参数。
  // 本地预览地址一般走不通这条路，换不到就当没连过。
  useEffect(() => {
    void consumeOAuthCallback().then((ok) => {
      if (ok) setMobileView('gather');
    });
  }, []);

  useEffect(() => {
    rememberRef.current = rememberMe;
  }, [rememberMe]);

  useEffect(() => {
    setUserReduced(state.reducedMotion);
  }, [state.reducedMotion]);

  useEffect(() => {
    document.documentElement.dataset.reduced = state.reducedMotion ? 'true' : 'false';
  }, [state.reducedMotion]);

  useEffect(() => {
    // 弹窗 / 浮层通过 portal 挂在 body 下，季节变量要同步到 body 才能让雾层跟着变色。
    document.body.dataset.season = state.season;
  }, [state.season]);

  useEffect(() => {
    if (seededRef.current) return;
    if (new URLSearchParams(window.location.search).get('demo') !== '1') return;
    // 先等存储层读完：否则首帧的空状态会先盖掉已有的珍藏。
    if (!state.hydrated) return;
    if (state.echoes.length > 0 || state.plan) return;
    seededRef.current = true;
    demoEchoes().forEach((echo) => dispatch({ type: 'ADD_ECHO', echo }));
    demoStones().forEach((stone) => dispatch({ type: 'ADD_STONE', stone }));
    dispatch({ type: 'SET_PLAN', plan: demoPlan() });
  }, [dispatch, state.echoes.length, state.plan, state.hydrated]);

  useEffect(() => {
    if (state.fiveEchoSeed > fiveRef.current) {
      fiveRef.current = state.fiveEchoSeed;
      setFiveShow(true);
      const timer = window.setTimeout(() => setFiveShow(false), 4600);
      return () => window.clearTimeout(timer);
    }
  }, [state.fiveEchoSeed]);

  useEffect(
    () => () => {
      if (rippleTimer.current) window.clearTimeout(rippleTimer.current);
      if (justSavedTimer.current) window.clearTimeout(justSavedTimer.current);
      if (relateTimer.current) window.clearTimeout(relateTimer.current);
      if (relateHideTimer.current) window.clearTimeout(relateHideTimer.current);
    },
    [],
  );

  // 静默态写进 ref，让关联判定随时读到当下的值。
  useEffect(() => {
    quietModeRef.current = quietMode;
  }, [quietMode]);

  const notify = useCallback(
    (text: string, hint?: string) => {
      dispatch({ type: 'TOAST', toast: { id: Date.now() + Math.random(), text, hint } });
    },
    [dispatch],
  );

  /**
   * 存入一条回音后，看看山谷里有没有一段离得不远的旧回音。
   * 六项条件全满足才提示；判定全在本地，不调用模型，也不解释关联。
   */
  const maybeRelate = useCallback(
    (echo: Echo) => {
      if (relateTimer.current) window.clearTimeout(relateTimer.current);
      // 镜像回音是写给自己的话，不参与配对。
      if (echo.mirror) return;
      // 让存入的涟漪先播完，再轻声说这一句。
      relateTimer.current = window.setTimeout(() => {
        const current = stateRef.current;
        if (current.relateMuted) return;
        // 高敏感时刻不翻旧回音：刚触发过危机或边界兜底、正处在静默态、刚说过想停。
        if (Date.now() - lastCrisisAt.current < 5 * 60 * 1000) return;
        if (quietModeRef.current !== 'off') return;

        const related = findRelated(echo, current.echoes);
        if (!related) return;
        const pair = `${echo.id}|${related.id}`;
        if (current.relatedPairs.includes(pair)) return;

        dispatch({ type: 'SET_RELATE_HINT', newId: echo.id, oldId: related.id });
        // 没有动作就自己收起来，不停在那里等回答。
        if (relateHideTimer.current) window.clearTimeout(relateHideTimer.current);
        relateHideTimer.current = window.setTimeout(() => {
          dispatch({ type: 'DISMISS_RELATE' });
        }, 8000);
      }, 2000);
    },
    [dispatch],
  );

  /** 从任意入口（对话确认 / 节点独白 / 手账拆解）保存一条回音；只存文字与时间。 */
  const saveEchoText = useCallback(
    (text: string, mirror = false, fromJournal = false) => {
      // 编辑框上限 300 字：入口统一按这个长度收，避免存进去以后编辑不了。
      const trimmed = text.trim().slice(0, 300);
      if (!trimmed) return false;
      const activeCount = stateRef.current.echoes.filter((echo) => !echo.archived).length;
      if (activeCount >= 10) {
        notify(COPY.toasts.echoFull);
        return false;
      }
      const echo: Echo = {
        id: uid('echo'),
        text: trimmed,
        createdAt: Date.now(),
        mirror,
        ...(fromJournal ? { fromJournal: true } : {}),
      };
      dispatch({ type: 'ADD_ECHO', echo });
      notify(COPY.toasts.saved);
      setJustSavedId(echo.id);
      if (justSavedTimer.current) window.clearTimeout(justSavedTimer.current);
      justSavedTimer.current = window.setTimeout(() => setJustSavedId(null), 3600);
      if (rippleTimer.current) window.clearTimeout(rippleTimer.current);
      setRipple({ text: trimmed, key: Date.now() });
      rippleTimer.current = window.setTimeout(() => setRipple(null), 3000);
      maybeRelate(echo);
      return true;
    },
    [dispatch, notify, maybeRelate],
  );

  const focusComposer = useCallback(() => {
    window.setTimeout(() => composerRef.current?.focus(), 120);
  }, []);

  /** 练习 → 回音草稿：只把一句话填进回音谷，绝不自动保存。 */
  const draftFromExercise = useCallback(
    (name: string) => {
      setExercise(null);
      setMobileView('valley');
      setTab('echoes');
      setEchoSection('echoes');
      setEchoView('active');
      setEchoDraft({ text: DRAFT_PREFIX(name), nonce: Date.now(), source: name });
      notify('草稿放进回音谷了，确认之后才会存下来。');
    },
    [notify],
  );

  const saveEchoDraft = useCallback(
    (text: string) => {
      const ok = saveEchoText(text);
      if (ok) setEchoDraft(null);
      return ok;
    },
    [saveEchoText],
  );

  const discardEchoDraft = useCallback(() => {
    setEchoDraft(null);
  }, []);

  /** 首次启动的两个选项：确认进珍藏，或本次只用会话。 */
  const chooseFirstRun = useCallback(
    (choice: 'local' | 'session') => {
      if (choice === 'local') {
        ackNotice();
        if (mode !== 'local') switchMode('local');
      } else {
        // 本次不落库；下次打开会再问一次。
        switchMode('session');
      }
      setFirstRunOpen(false);
    },
    [mode, switchMode],
  );

  const exportBackup = useCallback(async () => {
    const backup = await buildBackup();
    downloadText(`回音谷_本地珍藏_${fileStamp()}.json`, JSON.stringify(backup, null, 2));
  }, []);

  const importBackup = useCallback(
    async (file: File) => {
      const raw = await file.text();
      const parsed = parseBackup(raw);
      await applyBackup(parsed);
      await reload();
      return mode === 'local'
        ? `已经恢复了 ${parsed.echoes.length} 条回音${parsed.plan ? '和这一份小路计划' : ''}。`
        : '已经恢复到本地珍藏。现在是会话模式，切回珍藏就能看见。';
    },
    [mode, reload],
  );

  const wipeEverything = useCallback(async () => {
    await wipe();
    setEchoDraft(null);
    notify('山谷空下来了。');
  }, [notify, wipe]);

  /** 「听一听」：只带回旧回音的原话与时间，再问一句，不做分析也不做对比。 */
  const relateListen = useCallback(
    (hint: { newId: string; oldId: string }) => {
      if (relateHideTimer.current) window.clearTimeout(relateHideTimer.current);
      const old = stateRef.current.echoes.find((echo) => echo.id === hint.oldId);
      dispatch({ type: 'DISMISS_RELATE' });
      if (old) setRelateEcho(old);
    },
    [dispatch],
  );

  /** 「先不用」：收起提示，本会话不再提示任何关联。 */
  const relateSkip = useCallback(() => {
    if (relateHideTimer.current) window.clearTimeout(relateHideTimer.current);
    dispatch({ type: 'DISMISS_RELATE', mute: true });
  }, [dispatch]);

  /** 「写一句给自己」：把用户自己的话交给既有确认流程，绝不自动存、绝不把摘句当原话。 */
  const quietWriteSelf = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setQuietMode('off');
      setQuietPanelOpen(false);
      dispatch({
        type: 'SET_OFFER',
        offer: {
          id: uid('offer'),
          text: trimmed,
          at: Date.now(),
          silent: true,
          sourceMessageId: `quiet-${uid('msg')}`,
        },
      });
    },
    [dispatch],
  );

  /** 方式 B：联动音乐库切到山谷舒缓第一首并展开面板；播放仍需用户再点一次。 */
  const quietListen = useCallback(() => {
    window.dispatchEvent(new CustomEvent('echo-valley:music', { detail: { group: 'calm' } }));
  }, []);

  /** 危机表述：立即退出静默态、不追问，原样输出第 3 条固定话术。 */
  const quietCrisis = useCallback(
    (text: string) => {
      setQuietMode('off');
      setQuietPanelOpen(false);
      // 记一下时刻：这之后的一段时间里不翻旧回音。
      lastCrisisAt.current = Date.now();
      dispatch({ type: 'DISMISS_RELATE' });
      dispatch({
        type: 'ADD_MESSAGE',
        message: {
          id: uid('msg'),
          role: 'user',
          text,
          time: Date.now(),
        },
      });
      dispatch({
        type: 'ADD_MESSAGE',
        message: {
          id: uid('msg'),
          role: 'assistant',
          text: FALLBACKS.crisis,
          time: Date.now(),
        },
      });
    },
    [dispatch],
  );

  /** 捡起一颗石子：别人的话只进溪滩，不进回音、不进小路。 */
  const pickStone = useCallback(
    (draft: Omit<Stone, 'id' | 'saved_at'>) => {
      const stone: Stone = { ...draft, id: uid('stone'), saved_at: Date.now() };
      dispatch({ type: 'ADD_STONE', stone });
      setPickStoneOpen(false);
      setPickPreset({ text: '', source: '' });
      setEchoSection('stones');
      setTab('echoes');
      setJustPickedId(stone.id);
      window.setTimeout(() => setJustPickedId((current) => (current === stone.id ? null : current)), 1400);
      notify(COPY.stone.saved);
    },
    [dispatch, notify],
  );

  /** 打开捡石子弹窗；可从对话/候选带一句预填过来。 */
  const openPickStone = useCallback((text = '', source = '') => {
    setPickPreset({ text, source });
    setPickStoneOpen(true);
  }, []);

  /** 输入框里递过来的一颗旧石子：切到溪滩并直接打开它那一页。 */
  const openStoneById = useCallback((id: string) => {
    setMobileView('valley');
    setTab('echoes');
    setEchoSection('stones');
    setStoneFocus(id);
  }, []);

  /** 放进水里：石子原文绝不进回音，只存用户自己写的那段，带极淡来源标记。 */
  const stoneIntoWater = useCallback(
    (stone: Stone, written: string) => {
      const value = written.trim();
      if (!value) return;
      const hit = detectFallback(value);
      if (hit?.level === 'crisis') {
        lastCrisisAt.current = Date.now();
        dispatch({ type: 'DISMISS_RELATE' });
        dispatch({
          type: 'ADD_MESSAGE',
          message: { id: uid('msg'), role: 'user', text: value, time: Date.now() },
        });
        dispatch({
          type: 'ADD_MESSAGE',
          message: { id: uid('msg'), role: 'assistant', text: FALLBACKS.crisis, time: Date.now() },
        });
        return;
      }
      // 三个入口共用同一条上限：回音编辑框是 300 字，这里截到 120 会把用户后半句吞掉。
      const trimmed = value.slice(0, 300);
      const activeCount = stateRef.current.echoes.filter((echo) => !echo.archived).length;
      if (activeCount >= 10) {
        notify(COPY.toasts.echoFull);
        return;
      }
      const echo: Echo = {
        id: uid('echo'),
        text: trimmed,
        createdAt: Date.now(),
        fromStone: true,
      };
      dispatch({ type: 'ADD_ECHO', echo });
      setJustSavedId(echo.id);
      if (justSavedTimer.current) window.clearTimeout(justSavedTimer.current);
      justSavedTimer.current = window.setTimeout(() => setJustSavedId(null), 3600);
      if (rippleTimer.current) window.clearTimeout(rippleTimer.current);
      setRipple({ text: trimmed, key: Date.now() });
      rippleTimer.current = window.setTimeout(() => setRipple(null), 3000);
      notify(COPY.stone.intoWaterDone, COPY.stone.fromStoneMark);
      maybeRelate(echo);
      // 石子仍留在溪滩，只是波纹痕淡一下——用 justPickedId 复用柔光提示。
      setJustPickedId(stone.id);
      window.setTimeout(() => setJustPickedId((current) => (current === stone.id ? null : current)), 1200);
    },
    [dispatch, notify, maybeRelate],
  );

  /** 垫到路上：把石子文字送进小路编辑卡，由用户自己定日期与时长；无计划先建路。 */
  const stoneToPath = useCallback(
    (stone: Stone) => {
      if (!stateRef.current.plan) {
        notify('先有一点点路，才垫得上去。一起把路标出来吧。');
        setPlanOpen(true);
        return;
      }
      // 方法类石子若已有直答拆出的小动作，垫到路上先用那条动作；否则用原文。
      const draftText = stone.steps?.[0]?.trim() || stone.text;
      setStoneDraft({ text: draftText, key: Date.now() + Math.random() });
      setMobileView('path');
    },
    [notify],
  );

  const requestReply = useCallback(
    (text: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setTyping(true);
      const current = stateRef.current;
      const assistantTurns = current.messages.filter((message) => message.role === 'assistant').length;
      const lastAssistant = [...current.messages].reverse().find((message) => message.role === 'assistant');
      replyTimer.current = window.setTimeout(async () => {
        try {
          if (!mountedRef.current) return;
          const output = respond({
            text,
            assistantTurns,
            heavyTurns: current.heavyTurns,
            lastWeather: lastAssistant?.weather?.kind,
            mirrorStage: current.mirrorStage as MirrorStage,
            recallWait: current.recallWait,
            echoes: current.echoes.filter((echo) => !echo.archived),
            lastDeclinedText: current.lastDeclinedText,
          });

          if (output.weather) setWeatherKind(output.weather);

          // 危机、固定边界话术、用户说想停：这之后的一段时间不翻旧回音。
          if (output.crisis || output.stop) {
            lastCrisisAt.current = Date.now();
            dispatch({ type: 'DISMISS_RELATE' });
          }

          let reply = output.reply;
          const activeEchoes = current.echoes.filter((echo) => !echo.archived).length;
          if (llmConfigured() && output.allowLlm && activeEchoes < 10) {
            // 「让山谷记得我」只在用户主动打开时，才把已保存的回音带进这次对话。
            // 挑的是和这句话最接近的 1–2 条，而不是最近几条：接得上就够了，不翻旧账。
            const saved = current.echoes.filter((echo) => !echo.archived);
            const memories = rememberRef.current
              ? (() => {
                  const near = pickSimilar(text, saved, (echo) => echo.text, 2, 0.16);
                  const picked = near.length
                    ? near
                    : saved.slice(-2); // 对不上任何一条时，只带最近两句，保持连贯
                  return picked.map((echo) => echo.text);
                })()
              : [];
            const generated = await generateWithLlm(current.messages, text, memories, {
              examSoon: examSoonRef.current,
            });
            if (!mountedRef.current) return;
            if (generated) reply = generated;
          }

          if (!mountedRef.current) return;
          const message = {
            id: uid('msg'),
            role: 'assistant' as const,
            text: reply,
            time: Date.now(),
            weather: output.weather
              ? { kind: output.weather, text: COPY.weather[output.weather] }
              : undefined,
          };
          dispatch({ type: 'ADD_MESSAGE', message });
          if (output.offer) {
            const offer: EchoOffer = {
              id: uid('offer'),
              text: output.offer.text,
              at: output.offer.at,
              mirror: current.mirrorStage === 'writing' || undefined,
              sourceMessageId: message.id,
            };
            dispatch({ type: 'SET_OFFER', offer });
          }
          if (output.mirrorStage) {
            dispatch({ type: 'SET_MIRROR_STAGE', stage: output.mirrorStage });
          }
          if (output.mirrorInvite) {
            dispatch({
              type: 'SET_MIRROR_INVITE',
              invite: { id: uid('mirror'), sourceMessageId: message.id },
            });
          }
          if (output.recallWait !== undefined) {
            dispatch({ type: 'SET_RECALL_WAIT', value: output.recallWait });
          }
          if (output.openPlanner) {
            setPlanOpen(true);
          }
        } catch {
          if (mountedRef.current) notify(COPY.toasts.network);
        } finally {
          replyTimer.current = null;
          busyRef.current = false;
          if (mountedRef.current) setTyping(false);
        }
      }, 720);
    },
    [dispatch, notify],
  );

  // 记下是否还挂载着：卸载后不再补发消息，也不留下一条定时器。
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (replyTimer.current !== null) {
        window.clearTimeout(replyTimer.current);
        replyTimer.current = null;
      }
    };
  }, []);

  const send = useCallback(
    (raw: string, silent: boolean) => {
      const text = raw.trim();
      if (!text || busyRef.current) return;
      const message = {
        id: uid('msg'),
        role: 'user' as const,
        text,
        time: Date.now(),
        quiet: silent || undefined,
      };
      dispatch({ type: 'ADD_MESSAGE', message });
      if (/学不进|不想学|累|焦虑|难受|害怕|崩|内耗|撑|一个人|没力气|失眠/.test(text)) {
        dispatch({ type: 'BUMP_HEAVY' });
      }

      if (silent) {
        dispatch({
          type: 'SET_OFFER',
          offer: {
            id: uid('offer'),
            text,
            at: Date.now(),
            silent: true,
            sourceMessageId: message.id,
          },
        });
        return;
      }

      setMobileView('valley');
      requestReply(text);
    },
    [dispatch, requestReply],
  );

  const acceptOffer = useCallback(() => {
    const offer = stateRef.current.offer;
    if (!offer) return;
    saveEchoText(offer.text, offer.mirror);
  }, [saveEchoText]);

  const declineOffer = useCallback(() => {
    dispatch({ type: 'DECLINE_OFFER' });
  }, [dispatch]);

  const silentKeep = useCallback(() => {
    dispatch({ type: 'CLEAR_OFFER' });
  }, [dispatch]);

  /** 打开山谷帮手：用这条用户消息当上下文。 */
  const openCompanion = useCallback((mode: CompanionMode, text: string) => {
    setCompanion({ mode, text });
  }, []);

  const toggleRemember = useCallback(() => {
    setRememberMe((value) => {
      const next = !value;
      notify(next ? COPY.memory.on : COPY.memory.off);
      return next;
    });
  }, [notify]);

  const requestReplyForOffer = useCallback(() => {
    const offer = stateRef.current.offer;
    if (!offer) return;
    dispatch({ type: 'CLEAR_OFFER' });
    requestReply(offer.text);
  }, [dispatch, requestReply]);

  const acceptMirror = useCallback(() => {
    dispatch({ type: 'SET_MIRROR_STAGE', stage: 'writing' });
    dispatch({
      type: 'ADD_MESSAGE',
      message: {
        id: uid('msg'),
        role: 'assistant',
        text: '那就慢慢写。不用写得完整，一句就够。写完之后存不存，都由你决定。',
        time: Date.now(),
      },
    });
    focusComposer();
  }, [dispatch, focusComposer]);

  const declineMirror = useCallback(() => {
    dispatch({ type: 'SET_MIRROR_STAGE', stage: 'idle' });
    dispatch({
      type: 'ADD_MESSAGE',
      message: {
        id: uid('msg'),
        role: 'assistant',
        text: '好，那就先不换位置。想继续说，我在这里。',
        time: Date.now(),
      },
    });
  }, [dispatch]);

  const exitMirror = useCallback(() => {
    dispatch({ type: 'SET_MIRROR_STAGE', stage: 'done' });
    dispatch({
      type: 'ADD_MESSAGE',
      message: {
        id: uid('msg'),
        role: 'assistant',
        text: '好，那就不写。愿意停在这里，已经够了。想说点别的，或者先歇一会儿，都可以。',
        time: Date.now(),
      },
    });
  }, [dispatch]);

  const archiveEcho = useCallback(
    (echo: Echo, archived: boolean) => {
      dispatch({ type: 'ARCHIVE_ECHO', id: echo.id, archived });
      notify(archived ? COPY.toasts.archived : COPY.toasts.unarchived);
      setEchoOpenId(null);
    },
    [dispatch, notify],
  );

  const updateEcho = useCallback(
    (id: string, patch: Partial<Echo>) => {
      dispatch({ type: 'UPDATE_ECHO', id, patch });
    },
    [dispatch],
  );

  const pinnedEchoCount = state.echoes.filter((echo) => echo.pinned && !echo.archived).length;

  const togglePin = useCallback(
    (echo: Echo) => {
      const next = !echo.pinned;
      if (next && pinnedEchoCount >= 3) {
        notify(COPY.pinLimit);
        return;
      }
      dispatch({ type: 'TOGGLE_PIN', id: echo.id, pinned: next });
      notify(next ? COPY.pinHint : COPY.unpin);
    },
    [dispatch, notify, pinnedEchoCount],
  );

  const takeCard = useCallback(
    async (echo: Echo) => {
      try {
        await downloadEchoCard(echo);
        notify(COPY.toasts.cardSaved);
      } catch {
        notify(COPY.toasts.network);
      }
    },
    [notify],
  );

  const openPlanner = useCallback(() => {
    setPlanOpen(true);
    setMobileView('path');
  }, []);

  const handlePlan = useCallback(
    (plan: Plan) => {
      dispatch({ type: 'SET_PLAN', plan });
    },
    [dispatch],
  );

  const handleUpdatePlan = useCallback(
    (plan: Plan) => {
      dispatch({ type: 'SET_PLAN', plan: syncSummaries(plan) });
    },
    [dispatch],
  );

  const updatePlanItem = useCallback(
    (id: string, patch: Partial<PlanItem>) => {
      dispatch({ type: 'UPDATE_PLAN_ITEM', id, patch });
    },
    [dispatch],
  );

  const talkAbout = useCallback(
    (item: PlanItem) => {
      setTab('talk');
      setMobileView('valley');
      dispatch({
        type: 'ADD_MESSAGE',
        message: {
          id: uid('msg'),
          role: 'assistant',
          text: `这是「${item.direction}」这个节点。想从哪里说起，都可以。`,
          time: Date.now(),
        },
      });
      focusComposer();
    },
    [dispatch, focusComposer],
  );

  const doCsv = useCallback(() => {
    const plan = stateRef.current.plan;
    if (!plan) {
      notify(COPY.emptyExport);
      return;
    }
    try {
      const csv = buildCsv(plan);
      const stamp = fileStamp();
      downloadText(`回音谷_山间小路_${stamp}.csv`, csv, true);
      window.setTimeout(() => downloadText('使用说明.txt', CSV_USAGE_TXT, true), 420);
      notify(COPY.toasts.downloaded, COPY.toasts.downloadHint);
      setFoxWag((value) => value + 1);
      setExportOpen(false);
      setExportError(0);
    } catch (error) {
      console.error('[export]', { format: 'csv', code: 'UNKNOWN', retry: exportError });
      void error;
      setExportError((value) => Math.min(2, value + 1));
    }
  }, [exportError, notify]);

  const doExcel = useCallback(async () => {
    const plan = stateRef.current.plan;
    if (!plan || exportBusy) return;
    setExportBusy(true);
    try {
      const blob = await buildExcel(plan);
      downloadBlob(`回音谷_山间小路_${fileStamp()}.xlsx`, blob);
      notify(COPY.toasts.downloaded, COPY.toasts.downloadHint);
      setFoxWag((value) => value + 1);
      setExportOpen(false);
      setExportError(0);
    } catch (error) {
      console.error('[export]', { format: 'excel', code: 'UNKNOWN', retry: exportError });
      void error;
      setExportError((value) => Math.min(2, value + 1));
    } finally {
      setExportBusy(false);
    }
  }, [exportBusy, exportError, notify]);

  const doPrint = useCallback(() => {
    if (!stateRef.current.plan) return;
    setExportOpen(false);
    setFoxWag((value) => value + 1);
    window.setTimeout(() => window.print(), 90);
  }, []);

  const startExport = useCallback(
    (format: ExportFormat) => {
      setLastFormat(format);
      if (format === 'csv') doCsv();
      if (format === 'excel') void doExcel();
      if (format === 'print') doPrint();
    },
    [doCsv, doExcel, doPrint],
  );

  const retryExport = useCallback(() => {
    setExportError(0);
    startExport(lastFormat);
  }, [lastFormat, startExport]);

  const copyPlanText = useCallback(async () => {
    const plan = stateRef.current.plan;
    if (!plan) return;
    try {
      await navigator.clipboard.writeText(buildPlanText(plan));
      notify(COPY.toasts.copied);
    } catch {
      notify(COPY.toasts.network);
    }
  }, [notify]);

  const addDemoEchoes = useCallback(() => {
    const active = stateRef.current.echoes.filter((echo) => !echo.archived).length;
    if (active + 2 > 10) {
      notify(COPY.toasts.echoFull);
      return;
    }
    demoEchoes().forEach((echo) => dispatch({ type: 'ADD_ECHO', echo }));
    notify('演示回音已经放进山谷。');
  }, [dispatch, notify]);

  const addDemoPlan = useCallback(() => {
    dispatch({ type: 'SET_PLAN', plan: demoPlan() });
    setRehearsalOpen(false);
    setMobileView('path');
    notify('演示计划已经放进小路。');
  }, [dispatch, notify]);

  /** 先把要被带走的内容交给 Shredder，动画结束再真正落库删除。 */
  const beginShred = useCallback((text: string, meta: string, run: () => void) => {
    setConfirm(null);
    setShred({ id: uid(), text: text.length > 260 ? `${text.slice(0, 260)}…` : text, meta, run });
  }, []);

  const doConfirm = useCallback(() => {
    if (!confirm) return;
    if (confirm.kind === 'delete') {
      const target = confirm.echo;
      beginShred(target.text, `${COPY.timePrefix} ${echoTimeLabel(target.createdAt)}`, () => {
        dispatch({ type: 'DELETE_ECHO', id: target.id });
        notify(COPY.toasts.letGo);
        if (echoOpenId === target.id) setEchoOpenId(null);
      });
      return;
    }
    if (confirm.kind === 'clear') {
      beginShred('全部回音，连同溪滩上那句话与归档里的旧声音', '清空后不可恢复，只能靠之前的备份', () => {
        dispatch({ type: 'CLEAR_ECHOES' });
        notify(COPY.toasts.cleared);
      });
      return;
    }
    if (confirm.kind === 'stone-flow') {
      const target = confirm.stone;
      beginShred(target.text, '让它顺水走，溪滩上不再留着', () => {
        dispatch({ type: 'REMOVE_STONE', id: target.id });
        notify(COPY.stone.flowed);
      });
      return;
    }
    if (confirm.kind === 'reset') {
      dispatch({ type: 'RESET' });
      setWeatherKind(null);
      setTab('talk');
      setEchoView('active');
      setPlanOpen(false);
      setEchoOpenId(null);
      setRehearsalOpen(false);
      setEchoSection('echoes');
      setStoneDraft(null);
      setJustPickedId(null);
    }
    setConfirm(null);
  }, [confirm, dispatch, echoOpenId, notify, beginShred]);

  const echoOpen = state.echoes.find((echo) => echo.id === echoOpenId) ?? null;
  const planText = state.plan ? buildPlanText(state.plan) : '';

  const confirmCopy =
    confirm?.kind === 'clear'
      ? { title: COPY.clearTitle, body: COPY.clearBody, ok: COPY.clearConfirm, cancel: COPY.clearCancel }
      : confirm?.kind === 'stone-flow'
        ? {
            title: COPY.stone.flowConfirmTitle,
            body: COPY.stone.flowConfirmBody,
            ok: COPY.stone.flowConfirmOk,
            cancel: COPY.stone.flowConfirmCancel,
          }
        : confirm?.kind === 'reset'
        ? {
            title: '要清空这次会话吗？',
            body: '这次会话里的回音与小路都会空下来，山谷会重新安静。',
            ok: '清空这次会话',
            cancel: '再留一会儿',
          }
        : { title: COPY.confirmTitle, body: COPY.confirmBody, ok: COPY.confirmOk, cancel: COPY.confirmCancel };

  /** 进「静一下心」：顺手把静默态和面板收掉，免得切走了还留着半透明的一层。 */
  const openCalm = () => {
    setQuietMode('off');
    setQuietPanelOpen(false);
    setMobileView('calm');
  };

  /** 进「捡到一句话」：和静一下心并列的一级去处。 */
  const openGather = () => {
    setQuietMode('off');
    setQuietPanelOpen(false);
    setMobileView('gather');
  };

  /** 进「山谷手账」：和静一下心并列的一级去处，顺手收掉静默层。 */
  const openJournal = () => {
    setQuietMode('off');
    setQuietPanelOpen(false);
    setMobileView('journal');
  };

  const patchJournal = useCallback(
    (patch: Partial<import('./types').JournalState>) => dispatch({ type: 'SET_JOURNAL', patch }),
    [dispatch],
  );
  const clearJournal = useCallback(() => {
    dispatch({ type: 'CLEAR_JOURNAL' });
    notify('手账清空了，线索和写下的话都不再留着。');
  }, [dispatch, notify]);

  useEffect(() => {
    if (!state.hydrated) return;
    if (firstRunOpen) return;
    if (hasSeenTour()) return;
    const timer = window.setTimeout(() => setTourOpen(true), 700);
    return () => window.clearTimeout(timer);
  }, [state.hydrated, firstRunOpen]);

  const closeTour = useCallback(() => {
    setTourOpen(false);
    markTourSeen();
    setMobileView('valley');
    setTab('talk');
  }, []);

  const tourSteps: TourStep[] = [
    {
      id: 'welcome',
      title: '回音谷，一分钟认识这里',
      body: '左侧是主要去处：山谷在听写话、山间小路排这一周、静一下心做练习。它不解题、不做心理咨询，只陪你把节奏慢下来。',
      hint: '随时能在设置里重看这个引导。',
      enter: () => {
        setMobileView('valley');
        setTab('talk');
      },
    },
    {
      id: 'composer',
      title: '想说话，写在这里',
      target: '.composer-box',
      body: 'Enter 交给刘看山，Shift + Enter 换行。勾上「只想留一句话，不用回应」，它就只收下、不追问。不想开口时，旁边的「今天不想说话」还有别的走法。',
      hint: '没想好也可以先空着，山谷不催。',
    },
    {
      id: 'path',
      title: '山间小路：排这一周',
      target: '.path-panel .panel-head',
      enter: () => setMobileView('path'),
      body: '点「重新标一遍」走一遍向导：想去哪、大概多久、这周先动哪一件。排好的卡片可以拖到别的日子。',
    },
    {
      id: 'calm',
      title: '静一下心：九个很小的练习',
      target: '.calm-panel .calm-head',
      enter: () => setMobileView('calm'),
      body: '呼吸、身体扫描等，每个都写明时长和「做到哪里就可以停」，随时退出。',
    },
    {
      id: 'done',
      title: '从哪一步开始都行',
      body: '留下来的话在「回音与石子」里能翻看、置顶和归档；备份与清空在设置里。左侧导航随时切换，准备好了就开始。',
      enter: () => {
        setMobileView('valley');
        setTab('talk');
      },
    },
  ];

  return (
    <>
      <div
        className={`app season-${state.season} ${state.reducedMotion ? 'reduced' : ''}`}
        data-reduced={state.reducedMotion ? 'true' : 'false'}
      >
        <Sky idle={skyIdle} />
        <Ambience season={state.season} reduced={state.reducedMotion} />

        <Header
          season={state.season}
          onSeason={(season) => dispatch({ type: 'SET_SEASON', season })}
          reduced={state.reducedMotion}
          onReduced={(value) => dispatch({ type: 'SET_REDUCED', value })}
          onRehearsal={() => setRehearsalOpen(true)}
          onModelSettings={() => setModelSettingsOpen(true)}
        />

        <main
          className={`split ${
            mobileView === 'calm'
              ? 'calm-mode'
              : mobileView === 'gather'
                ? 'gather-mode'
                : mobileView === 'journal'
                  ? 'journal-mode'
                  : `mobile-${mobileView}`
          }`}
        >
          <PathPanel
            plan={state.plan}
            onOpenWizard={openPlanner}
            onUpdateItem={updatePlanItem}
            onChangePlan={handleUpdatePlan}
            onExport={() => {
              setExportError(0);
              setExportOpen(true);
            }}
            onCompare={() => setCompareOpen(true)}
            onOpenWeekReview={() => setWeekReviewOpen(true)}
            onTalkAbout={talkAbout}
            onSaveNote={(text) => saveEchoText(text)}
            onDragState={setFoxDragging}
            onItemMoved={() => setFoxWag((value) => value + 1)}
            className={mobileView === 'path' ? 'mobile-active' : ''}
            active={mobileView === 'path'}
            stoneDraft={stoneDraft}
            onPickStone={(text) => openPickStone(text, state.plan?.goal ?? '知乎经验')}
          />
          <ValleyPanel
            ripple={ripple}
            tracking={foxDragging}
            dragWagKey={foxWag}
            weatherKind={weatherKind}
            tab={tab}
            onTab={setTab}
            onOpenPlan={openPlanner}
            season={state.season}
            messages={state.messages}
            echoes={state.echoes}
            offer={state.offer}
            mirrorInvite={state.mirrorInvite}
            mirrorStage={state.mirrorStage}
            typing={typing}
            onSend={send}
            onAcceptOffer={acceptOffer}
            onDeclineOffer={declineOffer}
            onRequestReply={requestReplyForOffer}
            onSilentKeep={silentKeep}
            onAcceptMirror={acceptMirror}
            onDeclineMirror={declineMirror}
            onExitMirror={exitMirror}
            echoView={echoView}
            onEchoView={setEchoView}
            tagFilter={state.tagFilter}
            onTagFilter={(value) => dispatch({ type: 'SET_TAG_FILTER', value })}
            onOpenEcho={(echo) => setEchoOpenId(echo.id)}
            onArchiveEcho={archiveEcho}
            onDeleteEcho={(echo) => setConfirm({ kind: 'delete', echo })}
            onClearEchoes={() => setConfirm({ kind: 'clear' })}
            quietPanelOpen={quietPanelOpen}
            onQuietPanelOpen={setQuietPanelOpen}
            quietMode={quietMode}
            onQuietMode={setQuietMode}
            onQuietWriteSelf={quietWriteSelf}
            onQuietListen={quietListen}
            onQuietCrisis={quietCrisis}
            reduced={state.reducedMotion}
            onTogglePin={togglePin}
            pinnedCount={pinnedEchoCount}
            justSavedId={justSavedId}
            composerRef={composerRef}
            className={mobileView === 'valley' ? 'mobile-active' : ''}
            echoSection={echoSection}
            onEchoSection={setEchoSection}
            stones={state.stones}
            justPickedId={justPickedId}
            onStoneIntoWater={stoneIntoWater}
            onStoneToPath={stoneToPath}
            onStoneLetFlow={(stone) => setConfirm({ kind: 'stone-flow', stone })}
            onStoneReorder={(id, targetId) => dispatch({ type: 'REORDER_STONE', id, targetId })}
            onStoneTags={(id, tags) => dispatch({ type: 'UPDATE_STONE', id, patch: { tags } })}
            onOpenStone={(id) => openStoneById(id)}
            stoneFocus={stoneFocus}
            onStoneFocusHandled={() => setStoneFocus(null)}
            relateHint={state.relateHint}
            onRelateListen={relateListen}
            onRelateSkip={relateSkip}
            onHelper={openCompanion}
            rememberMe={rememberMe}
            onToggleRemember={toggleRemember}
            echoDraft={echoDraft}
            onEchoSave={saveEchoDraft}
            onEchoThread={() => setEchoThreadOpen(true)}
            examSoon={examSoon}
            returnStone={returnStone}
            onEchoDiscard={discardEchoDraft}
            onQuietCalm={openCalm}
          />
          {mobileView === 'calm' ? (
            <Suspense fallback={null}>
              <CalmPanel
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenSafety={() => setSafetyOpen(true)}
                onStart={(item) => setExercise(item)}
                onBack={() => setMobileView('valley')}
                mood={
                  [...state.echoes].reverse().find((echo) => !echo.archived && echo.mood)?.mood ?? null
                }
              />
            </Suspense>
          ) : null}
          {mobileView === 'gather' ? (
            <Suspense fallback={null}>
              <StoneGather
                stones={state.stones}
                mood={
                  [...state.echoes].reverse().find((echo) => echo.mood)?.mood ?? null
                }
                onPick={(text, source) => openPickStone(text, source)}
                onWrite={() => openPickStone()}
                onOpenStones={() => {
                  setMobileView('valley');
                  setTab('echoes');
                  setEchoSection('stones');
                }}
                onBack={() => setMobileView('valley')}
              />
            </Suspense>
          ) : null}
          {mobileView === 'journal' ? (
            <Suspense fallback={null}>
              <JournalPanel
                journal={state.journal}
                plan={state.plan}
                echoes={state.echoes}
                modelOn={llmConfigured()}
                onPatch={patchJournal}
                onClear={clearJournal}
                onBack={() => setMobileView('valley')}
                onOpenSafety={() => setSafetyOpen(true)}
                onOpenWeekReview={() => setWeekReviewOpen(true)}
                onSaveEcho={(text) => saveEchoText(text, false, true)}
              />
            </Suspense>
          ) : null}
        </main>

        <nav className="side-nav mobile-nav" aria-label="主要去处">
          <button
            type="button"
            className={mobileView === 'valley' && tab === 'talk' ? 'is-on' : ''}
            aria-pressed={mobileView === 'valley' && tab === 'talk'}
            onClick={() => {
              setMobileView('valley');
              setTab('talk');
            }}
          >
            <span className="side-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3A7.5 7.5 0 1 1 20 11.5Z" />
                <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" />
              </svg>
            </span>
            <span className="side-nav-label">山谷在听</span>
          </button>
          <button
            type="button"
            className={mobileView === 'path' ? 'is-on' : ''}
            aria-pressed={mobileView === 'path'}
            onClick={() => setMobileView('path')}
          >
            <span className="side-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 18.5h4l3.5-6h4L20 6" />
                <circle cx="4" cy="18.5" r="1.4" />
                <circle cx="20" cy="6" r="1.4" />
              </svg>
            </span>
            <span className="side-nav-label">山间小路</span>
          </button>
          <button
            type="button"
            className={`side-nav-echoes ${mobileView === 'valley' && tab === 'echoes' ? 'is-on' : ''}`}
            aria-pressed={mobileView === 'valley' && tab === 'echoes'}
            onClick={() => {
              setMobileView('valley');
              setTab('echoes');
            }}
          >
            <span className="side-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="15" r="2.6" />
                <circle cx="15.5" cy="9" r="2.6" />
                <path d="M4 19.5h16" />
              </svg>
            </span>
            <span className="side-nav-label">回音与石子</span>
          </button>
          <button
            type="button"
            className={mobileView === 'gather' ? 'is-on' : ''}
            aria-pressed={mobileView === 'gather'}
            onClick={openGather}
          >
            <span className="side-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7 8.5c0-2 2-3.6 4.6-3.6 2.4 0 4.4 1.4 4.4 3.3 0 1.6-1.3 2.4-3 2.9" />
                <path d="M12.5 14.6c0 2-2 3.6-4.6 3.6-2.4 0-4.4-1.4-4.4-3.3 0-1.6 1.3-2.4 3-2.9" />
                <path d="M15.6 17.8c1.9-.4 3.2-1.5 3.2-2.9 0-1.3-1-2.3-2.4-2.7" />
              </svg>
            </span>
            <span className="side-nav-label">{COPY.stone.gatherNav}</span>
          </button>
          <button
            type="button"
            className={mobileView === 'calm' ? 'is-on' : ''}
            aria-pressed={mobileView === 'calm'}
            onClick={openCalm}
          >
            <span className="side-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="7" />
                <circle cx="12" cy="12" r="2.6" />
              </svg>
            </span>
            <span className="side-nav-label">静一下心</span>
          </button>
          <button
            type="button"
            className={mobileView === 'journal' ? 'is-on' : ''}
            aria-pressed={mobileView === 'journal'}
            onClick={openJournal}
          >
            <span className="side-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 4.5h11a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2V4.5Z" />
                <path d="M5 17.5h13" />
                <path d="M9 8.5h6M9 12h4" />
              </svg>
            </span>
            <span className="side-nav-label">山谷手账</span>
          </button>
          <button
            type="button"
            className="side-nav-settings"
            onClick={() => setSettingsOpen(true)}
          >
            <span className="side-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3.2" />
                <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" />
              </svg>
            </span>
            <span className="side-nav-label">设置</span>
          </button>
        </nav>

        {fiveShow ? <p className="five-echo">{COPY.fiveEcho}</p> : null}
      </div>

      <PrintSheets plan={state.plan} />

      {modelSettingsOpen ? (
        <Suspense fallback={null}>
          <ModelSettingsModal open onClose={() => setModelSettingsOpen(false)} />
        </Suspense>
      ) : null}

      {planOpen ? (
        <Suspense fallback={null}>
          <PlanWizard
            open
            plan={state.plan}
            onClose={() => setPlanOpen(false)}
            onPlan={handlePlan}
            onUpdatePlan={handleUpdatePlan}
          />
        </Suspense>
      ) : null}

      {echoOpen ? (
        <Suspense fallback={null}>
          <EchoModal
            echo={echoOpen}
            onClose={() => setEchoOpenId(null)}
            onArchive={archiveEcho}
            onDelete={(echo) => setConfirm({ kind: 'delete', echo })}
            onUpdate={updateEcho}
            onCard={(echo) => void takeCard(echo)}
          />
        </Suspense>
      ) : null}

      {weekReviewOpen ? (
        <Suspense fallback={null}>
          <WeekReview
            open
            plan={state.plan}
            echoes={state.echoes}
            onClose={() => setWeekReviewOpen(false)}
            onSaveEcho={(text) => {
              const ok = saveEchoText(text);
              if (ok) {
                setWeekReviewOpen(false);
                setMobileView('valley');
                setTab('echoes');
                setEchoSection('echoes');
              }
              return ok;
            }}
          />
        </Suspense>
      ) : null}

      {echoThreadOpen ? (
        <Suspense fallback={null}>
          <EchoThread open echoes={state.echoes} onClose={() => setEchoThreadOpen(false)} />
        </Suspense>
      ) : null}

      {pickStoneOpen ? (
        <Suspense fallback={null}>
          <PickStoneModal
            open
            presetText={pickPreset.text}
            presetSource={pickPreset.source}
            onClose={() => setPickStoneOpen(false)}
            onPick={pickStone}
            stones={state.stones}
            onSafety={() => {
              setPickStoneOpen(false);
              setSafetyOpen(true);
            }}
          />
        </Suspense>
      ) : null}

      {companion ? (
        <Suspense fallback={null}>
          <CompanionModal
            open
            mode={companion.mode}
            contextText={companion.text}
            onClose={() => setCompanion(null)}
          />
        </Suspense>
      ) : null}

      <Modal
        open={confirm !== null}
        title={confirmCopy.title}
        onClose={() => setConfirm(null)}
        label="confirm"
        footer={
          <>
            <button type="button" className="button ghost" onClick={() => setConfirm(null)}>
              {confirmCopy.cancel}
            </button>
            <button type="button" className="button primary" onClick={doConfirm}>
              {confirmCopy.ok}
            </button>
          </>
        }
      >
        <p className="dialog-text">{confirmCopy.body}</p>
      </Modal>

      <Modal
        open={exportOpen}
        title={COPY.exportDialogTitle}
        onClose={() => {
          setExportOpen(false);
          setExportError(0);
        }}
        label="export"
        footer={<p className="modal-foot-note">{FOOTER_SHORT}</p>}
      >
        {!state.plan ? (
          <>
            <p className="dialog-text">{COPY.emptyExport}</p>
            <div className="dialog-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  setExportOpen(false);
                  openPlanner();
                }}
              >
                {COPY.emptyExportTalk}
              </button>
              <button type="button" className="button ghost" onClick={() => setExportOpen(false)}>
                {COPY.emptyExportOk}
              </button>
            </div>
          </>
        ) : exportError > 0 ? (
          <>
            <p className="dialog-text">
              {exportError === 1 ? COPY.exportFail : COPY.exportFailAgain}
            </p>
            <div className="dialog-actions">
              <button type="button" className="button primary" onClick={retryExport}>
                {COPY.retry}
              </button>
              <button
                type="button"
                className="button ghost"
                onClick={() => {
                  setExportOpen(false);
                  setExportError(0);
                  setTextOpen(true);
                }}
              >
                {COPY.textFallback}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="dialog-text">{COPY.exportDialogBody}</p>
            <div className="export-options">
              <button type="button" className="export-option" onClick={() => startExport('csv')}>
                <span className="export-name">{COPY.exportCsv}</span>
                <span className="export-desc">适合自己在表格软件里继续改，也可以做统计。</span>
              </button>
              <button
                type="button"
                className="export-option"
                onClick={() => startExport('excel')}
                disabled={exportBusy}
              >
                <span className="export-name">{COPY.exportExcel}</span>
                <span className="export-desc">
                  {exportBusy ? '正在把表格放好……' : '带格式的阅读版，打开就能看，也能直接打印。'}
                </span>
              </button>
              <button type="button" className="export-option" onClick={() => startExport('print')}>
                <span className="export-name">{COPY.exportPrint}</span>
                <span className="export-desc">A4 黑白，三页手写版；不想开电脑时用。</span>
              </button>
            </div>
            <p className="export-small">{COPY.printHint}</p>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setExportOpen(false);
                setExportError(0);
                setTextOpen(true);
              }}
            >
              {COPY.textFallback}
            </button>
          </>
        )}
      </Modal>

      <Modal
        open={textOpen}
        title={COPY.textPlanTitle}
        onClose={() => setTextOpen(false)}
        label="text-plan"
        wide
        footer={
          <>
            <button type="button" className="button ghost" onClick={() => setTextOpen(false)}>
              {COPY.printMore3}
            </button>
            <button type="button" className="button primary" onClick={() => void copyPlanText()}>
              {COPY.textPlanCopy}
            </button>
          </>
        }
      >
        <pre className="plan-text">{planText}</pre>
      </Modal>

      <Modal
        open={compareOpen}
        title={COPY.compareTitle}
        onClose={() => setCompareOpen(false)}
        label="compare"
        wide
      >
        <Suspense fallback={null}>
          {compareOpen ? <CompareView plan={state.plan} echoes={state.echoes} /> : null}
        </Suspense>
      </Modal>

      {/* 「听一听」带回的旧回音：只有原话、时间和一句问话 */}
      <Modal
        open={Boolean(relateEcho)}
        title={COPY.actions.listen}
        onClose={() => setRelateEcho(null)}
        label="relate-echo"
        footer={
          <button type="button" className="button ghost" onClick={() => setRelateEcho(null)}>
            {COPY.relate.close}
          </button>
        }
      >
        {relateEcho ? (
          <div className="relate-recall">
            <blockquote>「{relateEcho.text}」</blockquote>
            <p className="relate-recall-time">{echoTimeLabel(relateEcho.createdAt)}</p>
            <p className="relate-recall-ask">{COPY.relate.after}</p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={rehearsalOpen}
        title={COPY.rehearsalTitle}
        onClose={() => setRehearsalOpen(false)}
        label="rehearsal"
        footer={
          <button type="button" className="button ghost" onClick={() => setRehearsalOpen(false)}>
            {COPY.close}
          </button>
        }
      >
        <p className="dialog-text">{COPY.rehearsalNote}</p>
        <p className="license-note">
          {llmConfigured()
            ? '这次排练接着知乎直答说话。'
            : '这次排练由本地对话引擎接住，断网也能走完。'}
        </p>
        <p className="license-note">{COPY.licenseNote}</p>
        <div className="rehearsal-actions">
          <button type="button" className="button ghost" onClick={addDemoEchoes}>
            {COPY.rehearsalEchoes}
          </button>
          <button type="button" className="button ghost" onClick={addDemoPlan}>
            {COPY.rehearsalPlan}
          </button>
          <button type="button" className="button ghost" onClick={() => setWeatherKind('mist')}>
            让山谷起雾
          </button>
          <button
            type="button"
            className="text-button danger-quiet"
            onClick={() => setConfirm({ kind: 'reset' })}
          >
            {COPY.rehearsalClear}
          </button>
        </div>
      </Modal>

      {exercise ? (
        <Suspense fallback={null}>
          <ExerciseModal exercise={exercise} onClose={() => setExercise(null)} onDraft={draftFromExercise} />
        </Suspense>
      ) : null}

      {settingsOpen ? (
        <Suspense fallback={null}>
          <SettingsModal
            open
            onClose={() => setSettingsOpen(false)}
            mode={mode}
            onSwitchMode={(next) => switchMode(next)}
            onExport={exportBackup}
            onImport={importBackup}
            onWipe={() => {
              beginShred('全部回音，连同山间小路上的这一版计划', '清空后不可恢复', () => {
                void wipeEverything();
              });
              return Promise.resolve();
            }}
            onOpenSafety={() => {
              setSettingsOpen(false);
              setSafetyOpen(true);
            }}
            onReplayTour={() => setTourOpen(true)}
          />
        </Suspense>
      ) : null}

      {safetyOpen ? (
        <Suspense fallback={null}>
          <SafetyModal open onClose={() => setSafetyOpen(false)} />
        </Suspense>
      ) : null}

      <FirstRunNotice open={firstRunOpen} onChoose={chooseFirstRun} />

      <TourGuide open={tourOpen && !firstRunOpen} steps={tourSteps} onClose={closeTour} />

      {shred ? (
        <div className="shred-layer" role="presentation">
          <div className="shred-card">
            <Suspense fallback={null}>
              <Shredder
                key={shred.id}
                text={shred.text}
                meta={shred.meta}
                onDone={() => {
                  shred.run();
                  setShred(null);
                }}
              />
            </Suspense>
          </div>
          <p className="shred-note">正在让它慢慢散开，不用做别的。</p>
        </div>
      ) : null}

      <Toasts toasts={state.toasts} onDone={(id) => dispatch({ type: 'DISMISS_TOAST', id })} />
    </>
  );
}


