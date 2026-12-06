import { buildPlan } from '../plan/build';
import type { Echo, Plan, Stone } from '../types';
import { addDays, isoDate, uid } from '../utils/date';

const day = 24 * 60 * 60 * 1000;

export function demoEchoes(): Echo[] {
  return [
    {
      id: uid('echo'),
      text: '我害怕努力没有回报。',
      createdAt: Date.now() - 3 * day,
      tag: '备考',
      mood: 'anxious',
    },
    {
      id: uid('echo'),
      text: '我是不是不适合考研。',
      createdAt: Date.now() - 7 * day,
      tag: '自我怀疑',
      mood: 'tired',
    },
    {
      id: uid('echo'),
      text: '计划表排到第三天就断了，后面的格子空着，我也不敢看。',
      createdAt: Date.now() - 10 * day,
      tag: '计划',
      mood: 'anxious',
    },
    {
      id: uid('echo'),
      text: '今天只读了两页，但读完的时候心里是静的。',
      createdAt: Date.now() - 13 * day,
      tag: '备考',
      mood: 'calm',
    },
    {
      id: uid('echo'),
      text: '室友六点就起来了，我听见她翻书的声音，就再也睡不着。',
      createdAt: Date.now() - 16 * day,
      tag: '比较',
      mood: 'anxious',
    },
    {
      id: uid('echo'),
      text: '不想把这一周算成失败，至少有一天我是真的坐下来了的。',
      createdAt: Date.now() - 21 * day,
      tag: '计划',
      mood: 'proud',
    },
  ];
}

export function demoPlan(): Plan {  const base = buildPlan({
    goal: '考研',
    horizon: '明年六月',
    dailyMinutes: 120,
    rhythm: '45 分钟',
  });

  const items = base.items.map((item) => {
    if (item.level === 'year') {
      return {
        ...item,
        direction: '把专业课基础慢慢打稳',
        arrangement: '上半年跟着课程走，下半年做专题梳理',
        planned_minutes: 36000,
        actual_minutes: 8400,
        status: 'doing' as const,
        note: '年末再回来看看',
      };
    }
    if (item.level === 'month') {
      return {
        ...item,
        direction: '把专业课第一轮过完',
        arrangement: '每周整理两章笔记，周末回看一次',
        planned_minutes: 4800,
        actual_minutes: 1200,
        status: 'doing' as const,
      };
    }
    if (item.is_buffer) return item;
    if (item.level === 'week') {
      if (item.plan_id.endsWith('-01')) {
        return {
          ...item,
          arrangement: '读专业课第三章，写三条自己的话',
          enough_point: '读完这一章就可以停',
          planned_minutes: 60,
          actual_minutes: 40,
          status: 'doing' as const,
          note: '慢一点也算在走',
        };
      }
      if (item.plan_id.endsWith('-02')) {
        return {
          ...item,
          arrangement: '把第三章的框架画一遍',
          enough_point: '画完框架就可以停',
          planned_minutes: 45,
          actual_minutes: 0,
          status: 'rest' as const,
          note: '今天先歇一会儿',
        };
      }
      return item;
    }
    if (item.level === 'day') {
      return {
        ...item,
        direction: '把第三章的思路理顺',
        arrangement: '先看一遍，再写三条自己的话',
        enough_point: '看完第一节就可以停',
        planned_minutes: 60,
        actual_minutes: 0,
        status: 'planned' as const,
        note: '今天状态一般，慢一点也没关系',
      };
    }
    return item;
  });

  // 这几天有一场模考：让「考前把语气放轻」这条在演示里也看得见。
  const examDay = isoDate(addDays(new Date(), 4));
  items.push({
    plan_id: `demo-exam-${base.weekStart}`,
    level: 'week',
    start_date: examDay,
    end_date: examDay,
    direction: '把模考当成一次普通的整套练习',
    arrangement: '上午做一套真题模考',
    enough_point: '做完一套就可以停',
    planned_minutes: 180,
    actual_minutes: 0,
    status: 'planned',
    is_buffer: false,
  });

  return { ...base, items };
}

/** 溪滩上本来就有的几颗：留给人自己决定怎么用，不预判、不打分。 */
export function demoStones(): Stone[] {
  const base = Date.now();
  return [
    {
      id: uid('stone'),
      text: '计划表排到第三天就断了，剩下的日子看着那张表发呆，越看越不想动。',
      source: '知乎「考研 cadence」话题下的一条回答',
      type: 'touch',
      my_note: '存着，提醒我表格断掉不等于整周白过。',
      tags: ['计划', '断掉'],
      saved_at: base - 5 * day,
    },
    {
      id: uid('stone'),
      text: '不是把一天塞满才算学，先把最难的那一章翻开十分钟，剩下的往往自己会接上。',
      source: '知乎「怎么开始复习」高赞回答',
      type: 'method',
      my_note: '用在不想开始的时候。',
      tags: ['开始'],
      saved_at: base - 2 * day,
    },
    {
      id: uid('stone'),
      text: '状态差的那天，能坐在书桌前就已经算在走了。',
      source: '知乎「备考心态」问题下的一条评论',
      type: 'touch',
      tags: ['状态'],
      saved_at: base - day,
    },
  ];
}

