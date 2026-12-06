import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COPY } from '../copy';
import type { Echo, Plan } from '../types';
import { Modal } from './Modal';
import { llmConfigured, recentlyRateLimited, generateWeekReview } from '../agent/llm';
import { weekItems, planWeekBuffer } from '../plan/build';
import { addDays, fromIso, isoDate } from '../utils/date';

interface WeekReviewProps {
  open: boolean;
  plan: Plan | null;
  echoes: Echo[];
  onClose: () => void;
  /** 用户确认后，把这段回顾存成一条回音（仍可再改）。 */
  onSaveEcho: (text: string) => boolean;
}

const MOOD_TEXT: Record<string, string> = {
  anxious: '紧绷',
  tired: '疲惫',
  calm: '平稳',
  good: '还好',
  light: '轻快',
  proud: '有成就感',
};

function shortDate(iso: string): string {
  const date = fromIso(iso);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 这一周是怎么走过来的：把已经发生的事按时间摆出来，再由直答串成几句话。
 *
 * 不打分、不比较、不预测下周；留白用上了和空着都算数。
 * 回顾本身不自动落库，用户点「收成一条回音」才存。
 */
export function WeekReview({ open, plan, echoes, onClose, onSaveEcho }: WeekReviewProps) {
  const [review, setReview] = useState('');
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const request = useRef(0);

  const week = useMemo(() => {
    if (!plan) return null;
    const start = plan.weekStart;
    const end = isoDate(addDays(fromIso(start), 6));
    const items = weekItems(plan);
    const buffer = planWeekBuffer(plan);
    const inWeek = echoes.filter((echo) => {
      if (echo.archived) return false;
      const day = isoDate(new Date(echo.createdAt));
      return day >= start && day <= end;
    });
    return { start, end, items, buffer, echoes: inWeek };
  }, [plan, echoes]);

  useEffect(() => {
    if (!open) return;
    setReview('');
    setNote('');
    setSaved(false);
    setLoading(false);
  }, [open]);

  /** 模型不可用时的本地版本：只陈述数字和事实，不评价。 */
  const localReview = useCallback(() => {
    if (!week) return '';
    const total = week.items.length;
    const done = week.items.filter((item) => item.status === 'doing').length;
    const later = week.items.filter((item) => item.status === 'later').length;
    const lines: string[] = [];
    lines.push(
      total
        ? `这周排了 ${total} 件，走完 ${done} 件${later ? `，还有 ${later} 件挪到改天` : ''}。`
        : '这周没有排具体的事，只留了空。',
    );
    lines.push(week.buffer && week.buffer.status === 'doing' ? '给生活留的那一格，你用上了。' : '留白那一格还空着，空着也算数。');
    if (week.echoes.length) lines.push(`这一周，你留下 ${week.echoes.length} 条自己的话。`);
    return lines.join('\n');
  }, [week]);

  const run = async () => {
    if (!week) return;
    if (!llmConfigured() || recentlyRateLimited()) {
      setReview(localReview());
      setNote('模型这会儿没接上，先用这周的实际情况说一遍。');
      return;
    }
    const token = request.current + 1;
    request.current = token;
    setLoading(true);
    setNote('');
    const generated = await generateWeekReview({
      items: week.items.map((item) => ({
        day: shortDate(item.start_date),
        text: item.arrangement,
        status: COPY.planStatus[item.status],
      })),
      echoes: week.echoes.map((echo) => echo.text),
      bufferUsed: week.buffer?.status === 'doing',
    }).catch(() => null);
    if (request.current !== token) return;
    setLoading(false);
    if (generated) {
      setReview(generated);
    } else {
      setReview(localReview());
      setNote(
        recentlyRateLimited()
          ? '知乎直答这会儿排到限流了，先用这周的实际情况说一遍；过一分钟再点一次就有。'
          : '这次没串成句子，先用这周的实际情况说一遍。',
      );
    }
  };

  const save = () => {
    const text = review.trim();
    if (!text) return;
    const ok = onSaveEcho(text);
    setSaved(ok);
    setNote(ok ? '已经存成一条回音，回到列表里能改能删。' : '这条没能存下，稍后再试一次。');
  };

  const printPage = () => {
    if (!week) return;
    const itemRows = week.items
      .map(
        (item) =>
          `<tr><td>${escapeHtml(shortDate(item.start_date))}</td><td>${escapeHtml(
            item.arrangement,
          )}</td><td>${escapeHtml(COPY.planStatus[item.status])}</td></tr>`,
      )
      .join('');
    const echoRows = week.echoes
      .map(
        (echo) =>
          `<li>${escapeHtml(echo.text)}<span class="meta">${escapeHtml(
            shortDate(isoDate(new Date(echo.createdAt))),
          )}${echo.mood ? ` · ${MOOD_TEXT[echo.mood]}` : ''}</span></li>`,
      )
      .join('');
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>这一周 · 回音谷</title>
<style>
  body{font-family:-apple-system,"Songti SC","Noto Serif SC",serif;color:#2b332c;margin:36px;line-height:1.9}
  h1{font-size:22px;font-weight:600;margin:0 0 4px}
  .sub{color:#7c857d;font-size:12px;margin:0 0 26px}
  h2{font-size:14px;margin:26px 0 8px;color:#4a544c;font-weight:600}
  p{font-size:13px;margin:6px 0;white-space:pre-wrap}
  table{border-collapse:collapse;width:100%;font-size:12px}
  td,th{border-bottom:1px solid #e3e7e1;padding:6px 4px;text-align:left;vertical-align:top}
  ul{padding-left:18px;font-size:13px}
  li{margin:6px 0}
  .meta{color:#8a938b;font-size:11px;margin-left:6px}
  footer{margin-top:30px;color:#8a938b;font-size:11px}
</style></head><body>
<h1>这一周</h1>
<p class="sub">${escapeHtml(shortDate(week.start))} — ${escapeHtml(shortDate(week.end))}${plan?.goal ? ` · ${escapeHtml(plan.goal)}` : ''}</p>
${review.trim() ? `<h2>走过来的样子</h2><p>${escapeHtml(review.trim())}</p>` : ''}
<h2>这一周的安排</h2>
${itemRows ? `<table><tr><th>日期</th><th>安排</th><th>状态</th></tr>${itemRows}</table>` : '<p>这周没有排具体的事。</p>'}
${
  week.buffer
    ? `<p>留白：${week.buffer.status === 'doing' ? '用上了' : '还空着，空着也算数'}。</p>`
    : ''
}
${echoRows ? `<h2>这一周留下的回音</h2><ul>${echoRows}</ul>` : ''}
<footer>回音谷 · 这份小册只是把这一周发生过的事放在一起，不打分，也不催下周。</footer>
</body></html>`;

    const sheet = window.open('', '_blank', 'width=820,height=1000');
    if (!sheet) {
      setNote('浏览器挡住了新窗口，允许弹窗后再试一次。');
      return;
    }
    sheet.document.open();
    sheet.document.write(html);
    sheet.document.close();
    sheet.focus();
    window.setTimeout(() => sheet.print(), 380);
  };

  return (
    <Modal
      open={open}
      title="这一周怎么走过来的"
      onClose={onClose}
      label="week-review"
      footer={
        <>
          <span className="modal-foot-note">不打分，也不催下周。</span>
          <button type="button" className="button ghost" onClick={printPage} disabled={!week}>
            打印这一页
          </button>
          <button type="button" className="button primary" onClick={save} disabled={!review.trim() || saved}>
            {saved ? '已存成回音' : '收成一条回音'}
          </button>
        </>
      }
    >
      {!week ? (
        <p className="week-review-empty">还没有一条路，先在「山间小路」里标出这一周。</p>
      ) : (
        <div className="week-review">
          <p className="week-review-range">
            {shortDate(week.start)} — {shortDate(week.end)}
            {plan?.goal ? ` · ${plan.goal}` : ''}
          </p>

          <section className="week-review-facts" aria-label="这一周的实际安排">
            {week.items.length ? (
              <ul>
                {week.items.map((item) => (
                  <li key={item.plan_id}>
                    <span className="week-review-day">{shortDate(item.start_date)}</span>
                    <span className="week-review-text">{item.arrangement}</span>
                    <span className={`week-review-status is-${item.status}`}>
                      {COPY.planStatus[item.status]}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="week-review-line">这周没有排具体的事，只留了空。</p>
            )}
            {week.buffer ? (
              <p className="week-review-line">
                留白那一格：{week.buffer.status === 'doing' ? '用上了' : '还空着，空着也算数'}。
              </p>
            ) : null}
            {week.echoes.length ? (
              <p className="week-review-line">这一周你留下 {week.echoes.length} 条自己的话。</p>
            ) : null}
          </section>

          <div className="week-review-actions">
            <button type="button" className="button ghost" onClick={() => void run()} disabled={loading}>
              {loading ? '正在串……' : review ? '再串一遍' : '让山谷把这周串一串'}
            </button>
            {note ? <span className="week-review-note">{note}</span> : null}
          </div>

          {review ? (
            <div className="week-review-body" aria-live="polite">
              {review.split(/\n+/).map((line, index) => (
                <p key={index}>{line}</p>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
