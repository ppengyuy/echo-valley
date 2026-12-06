/**
 * 模型回复的“口吻安检”。
 *
 * 真实模型偶尔会滑回助手腔、教程腔、鸡汤腔，或者替用户做决定。
 * 但早先的版本把「记录」「保存」「感叹号」「两个问句」这类**格式毛病**也当成硬错误，
 * 整句作废、再请求一次，最后退回本地——用户看到的就是“总在说模板句”。
 *
 * 现在的规则：
 * - 能就地改的（Markdown、列表、感叹号、英文、括号动作、超长、多个问号），改完继续用；
 * - 只有真正的红线（诊断/病症/药物、承诺结果、否定感受、自称 AI、替用户决定、称呼越界）才作废；
 * - 作废后由调用方重写一次，仍不合格才回本地。
 *
 * 本地引擎自己的输出不经过这里。
 */

export interface GuardedReply {
  ok: boolean;
  text: string;
  reasons: string[];
}

/** 命中即退回的说法：[关键词, 退回原因]（只留真正不能出现的） */
const HARD_WORDS: Array<[string, string]> = [
  // 套近乎 / 推离现实
  ['我完全理解', '套近乎'],
  ['我懂你', '套近乎'],
  ['只有我懂你', '套近乎'],
  ['你不需要别人', '把用户推离现实关系'],
  // 空承诺
  ['你一定行', '给承诺'],
  ['一定能', '给承诺'],
  ['一定会好', '给承诺'],
  ['一切都会好', '给承诺'],
  ['会好起来的', '给承诺'],
  ['保证提分', '给承诺'],
  ['包上岸', '给承诺'],
  // 否定感受 / 说教
  ['别想太多', '否定感受'],
  ['不要想太多', '否定感受'],
  ['想开点', '否定感受'],
  ['你应该', '说教'],
  ['你必须', '说教'],
  ['建议你', '说教'],
  // 心理标签 / 临床姿态
  ['抑郁症', '贴心理标签'],
  ['焦虑症', '贴心理标签'],
  ['社恐', '贴心理标签'],
  ['社交恐惧', '贴心理标签'],
  ['高敏感', '贴心理标签'],
  ['人格障碍', '贴心理标签'],
  ['双相', '贴心理标签'],
  ['强迫症', '贴心理标签'],
  ['心理疾病', '贴心理标签'],
  ['精神疾病', '贴心理标签'],
  ['创伤后应激', '贴心理标签'],
  ['诊断', '做评估'],
  ['量表', '做评估'],
  ['疗程', '摆出治疗方案'],
  ['治疗方案', '摆出治疗方案'],
  ['创伤治疗', '越界做治疗'],
  ['临床', '摆出临床姿态'],
  ['处方', '越界给医疗建议'],
  ['药物', '越界给医疗建议'],
  ['认知行为', '报流派名'],
  ['接纳承诺', '报流派名'],
  ['情绪聚焦', '报流派名'],
  ['核心信念', '用术语代替人话'],
  // 系统腔（只留整词，不再拦“记录/保存/数据/系统/设置/删除”）
  ['已保存', '系统腔'],
  ['保存成功', '系统腔'],
  ['保存到', '系统腔'],
  ['保存下来', '系统腔'],
  ['帮你保存', '系统腔'],
  ['为你保存', '系统腔'],
  ['为您保存', '系统腔'],
  ['操作成功', '系统腔'],
  ['操作失败', '系统腔'],
  ['数据库', '系统腔'],
  ['后台', '系统腔'],
  ['系统设置', '系统腔'],
  // 助手腔
  ['作为AI', '助手腔'],
  ['作为 AI', '助手腔'],
  ['助手', '助手腔'],
  ['机器人', '助手腔'],
  ['有什么可以帮', '助手腔'],
  ['很高兴为你', '助手腔'],
  ['很高兴能帮', '助手腔'],
  ['很高兴帮助', '助手腔'],
  ['随时告诉我', '助手腔'],
  ['希望对你', '助手腔'],
  // 替用户做决定
  ['存入山谷', '替用户做决定'],
  ['存为回音', '替用户做决定'],
  // 称呼越界
  ['亲爱的', '称呼过界'],
  ['宝贝', '称呼过界'],
];

const ACTION_PAREN = /（[^）\d]{1,8}）/;

function stripWrappingQuotes(text: string): string {
  const pairs: Array<[string, string]> = [
    ['「', '」'],
    ['『', '』'],
    ['“', '”'],
    ['"', '"'],
    ["'", "'"],
  ];
  for (const [left, right] of pairs) {
    if (text.startsWith(left) && text.endsWith(right) && text.length > left.length + right.length) {
      return text.slice(left.length, text.length - right.length).trim();
    }
  }
  return text;
}

/**
 * 把“能改的毛病”就地改掉：不改意思，只改形式。
 * 这一步不消耗额外 token，却是“出话率”提升的关键。
 */
export function repairReply(raw: string): string {
  let text = raw.replace(/\u200b|\ufeff/g, '').trim();
  // 模型爱给自己加前缀
  text = text.replace(/^(?:刘看山|看山|山谷)\s*(?:说|回答|轻声说)?\s*[:：]\s*/, '');
  text = text.replace(/^(?:回复|答)\s*[:：]\s*/, '');
  text = stripWrappingQuotes(text);
  text = text.replace(/您/g, '你');

  // Markdown / 标题 / 链接
  text = text.replace(/^#{1,6}\s*/gm, '');
  text = text.replace(/\*\*|__|`|~~/g, '');
  text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');

  // 逐行去列表符号；行尾没标点的补一句，避免多行并成“先把计划减半每天只做一件”这种粘连。
  text = text
    .split(/\r?\n/)
    .map((line) => {
      let item = line.replace(/^\s*(?:[-*•·]|\d{1,2}[.、)])\s+/, '').trim();
      if (!item) return '';
      if (!/[。？…；！!?，,、：:」』”"]$/.test(item)) item += '。';
      return item;
    })
    .filter(Boolean)
    .join('');

  // 括号里的动作描写
  text = text.replace(ACTION_PAREN, '');

  // 感叹号一律改成句号（刘看山不喊）
  text = text.replace(/[！!]/g, '。');

  // 只留第一个问号，其余降成句号：避免连环追问
  let questionSeen = false;
  text = text.replace(/[？?]/g, () => {
    if (questionSeen) return '。';
    questionSeen = true;
    return '？';
  });

  // 英文词与 OK：能换的换，剩下的删掉
  text = text.replace(/\bOK\b/gi, '好');
  text = text.replace(/[A-Za-z]{2,}/g, '');
  // 删完英文常留下悬空的空格，贴在中文标点前面很难看
  text = text.replace(/\s+([，。；：、！？])/g, '$1').replace(/[（(]\s+/g, '（');

  // 表情符号
  text = text.replace(/\p{Extended_Pictographic}/gu, '');

  // 教程式连接词改成口语
  text = text
    .replace(/首先[，,]/g, '先说，')
    .replace(/其次[，,]/g, '再说，')
    .replace(/再者[，,]/g, '还有，')
    .replace(/第一[，,]/g, '一是，')
    .replace(/第二[，,]/g, '二是，');

  // 压平换行与多余空格
  text = text.replace(/\s*\n+\s*/g, '').replace(/[ \t]{2,}/g, ' ').trim();

  // 超长：尽量切在句末，保留原有的信息量，不整段丢
  if (text.length > 240) {
    const head = text.slice(0, 240);
    const cut = Math.max(
      head.lastIndexOf('。'),
      head.lastIndexOf('？'),
      head.lastIndexOf('；'),
      head.lastIndexOf('…'),
    );
    text = cut >= 120 ? head.slice(0, cut + 1) : `${head.slice(0, 238)}…`;
  }

  if (text && !/[。？…；」』”"]$/.test(text)) text = `${text}。`;
  return text.trim();
}

/**
 * 检查一条模型回复。
 * 返回 ok=false 时 text 仍带着清理后的内容，方便调试；调用方不应展示它。
 */
export function checkReply(raw: string): GuardedReply {
  const text = repairReply(raw);
  const reasons: string[] = [];

  if (!text) {
    return { ok: false, text: '', reasons: ['没有说出任何内容'] };
  }
  if (text.length < 6) {
    reasons.push('太短了，没有接住用户');
  }

  // 先剔掉“否定式”的好话，避免“不一定会好”“我不建议你”被当成承诺或说教。
  const probe = text
    .replace(/不一定能|不一定会好|不一定行|不会好起来/g, '')
    .replace(/不建议你|不推荐你/g, '')
    .replace(/不用药物|不靠药物|不需要药物|不必吃药/g, '');
  for (const [word, reason] of HARD_WORDS) {
    if (probe.includes(word)) {
      reasons.push(`出现了不该说的「${word}」（${reason}）`);
      break;
    }
  }
  // 英文会被 repairReply 删掉，所以 AI 的判断要在原文上做。
  if (/\bAI\b|作为\s*AI/i.test(raw)) {
    reasons.push('自称或提到 AI');
  }

  return { ok: reasons.length === 0, text, reasons: [...new Set(reasons)] };
}
