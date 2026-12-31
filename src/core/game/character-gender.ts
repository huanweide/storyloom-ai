/**
 * 角色性别：统一口径 + 「依据档案确认」的纯逻辑（v3.69.0）
 *
 * 斯瑞指出的断链：
 *   - 角色卡「属性」不显示性别，只有编辑表单里有一个下拉；
 *   - 立绘早已按男性画出来，但生图链路推断出的性别没有写回；
 *   - 「补全档案」前端列着「性别」，后端补全清单里却没有这一项。
 * 于是人在图里、性子和经历里都明明写着，卡上仍要他亲手再确认一次。
 *
 * 这里只放确定性规则：
 *   · 存进档案的性别统一成 男 / 女 / 其他；
 *   · 从档案里收集已有证据（只读已有字段，不改字）；
 *   · 解析并收紧模型的核对结果——只有高/中置信、有原文依据的男/女才自动落账；
 *     低置信、未知、冲突、其他一律不写，留给玩家自己选。
 */

export type ConfirmedGender = "男" | "女" | "其他";
export type GenderConfidence = "high" | "medium" | "low";

export interface GenderInference {
  gender: ConfirmedGender | "";
  confidence: GenderConfidence;
  /** 档案里的原文依据（短句）；低置信/未知时可为空 */
  evidence: string;
  /** 没落账时的原因，给界面/排查看 */
  reason?: string;
  /** 是否达到自动写回的门槛 */
  accepted: boolean;
}

/** 统一读法：任何入口（表单、PATCH、旧数据）写进来的性别都先走这一道。 */
export function normalizeGender(raw: unknown): ConfirmedGender | "" {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return "";
  if (/^(男|男性|男子|男生|male|m|man|boy)$/.test(s)) return "男";
  if (/^(女|女性|女子|女生|姑娘|female|f|woman|girl)$/.test(s)) return "女";
  if (/^(其他|其它|other|non-binary|nonbinary)$/.test(s)) return "其他";
  return "";
}

/** 先读已写入的人物事实。剪影的默认造型不能作为性别证据。 */
export function cardGender(card: Record<string, any>, source?: Record<string, any>): ConfirmedGender | "" {
  for (const person of [card, source]) {
    for (const raw of [person?.gender, person?.sex, person?.appearanceProfile?.gender, person?.appearance3D?.gender]) {
      const gender = normalizeGender(raw);
      if (gender) return gender;
    }
  }
  for (const person of [card, source]) {
    if (!person) continue;
    const background = String(person.background || "").slice(0, 900);
    const mark = background.match(/(?:^|\n)[\s*【-]*性别[】*：:\s]*(男|女|其他|male|female)/i);
    if (mark) return normalizeGender(mark[1]);
    // 只看人物本人的称谓、容貌段、表格的人物描述。背景里的亲友或敌人不作依据。
    const appearance = background.match(/(?:^|\n)[\s*-]*(?:面貌|外貌|容貌|身形年龄)\*{0,2}[：:]([^\n]{1,125})/)?.[1]
      || background.split("\n").find(line => line.startsWith("|"))?.split("|")[3]?.split(/[；。]/)[0]
      || (background.length < 130 ? background.split(/[；。，]/)[0] : "");
    for (const raw of [person.title, person.role, person.appearance, appearance]) {
      const text = String(raw || "").split(/[；。\n]/)[0].slice(0, 95);
      const female = /女子|女侠|侍女|熟妇|少女|女帝|公主|王妃|皇后|郡主|丫鬟|姑娘|女修|女将|御姐|女神|女童|妇人|女郎|仙子/.test(text);
      const male = /男子|少年(?!女)|公子|世子|太子|皇子|王子|少爷|老汉|男修|男主|和尚|壮汉|男童|胡子|长髯|英俊|俊秀青年|男青年|男士/.test(text);
      if (male !== female) return male ? "男" : "女";
    }
  }
  return "";
}

export function normalizeGenderConfidence(raw: unknown): GenderConfidence {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "high" || s === "高") return "high";
  if (s === "medium" || s === "中") return "medium";
  return "low";
}

/**
 * 摘来的依据本身必须含明确的性别/称谓线索。
 * 「抱着旧册，指节敲了两下」这种中性动作不算依据——防模型随手抄一句动作当理由。
 * 代词只认单用的 他/她；「其他/他们」等先剔掉。具体指代谁仍由提示词约束模型核对。
 */
export function hasGenderClue(text: string): boolean {
  const s = String(text || "").replace(/其他|其她|他们|她们|他们|他人/g, "");
  return /(他|她|老奴|老夫|老身|老汉|汉子|壮汉|男子|女子|少年|少女|姑娘|公子|小姐|娘子|夫人|夫君|妻子|丈夫|父亲|母亲|爹爹|娘亲|兄弟|姐妹|师兄|师姐|师弟|师妹|先生|爷爷|奶奶|叔叔|婶婶|伯父|伯母|丫头|小子|小伙|男|女)/.test(s);
}

/** 比对摘句与原文时忽略空白、引号与标点（只比字面，不改字）。 */
function squeezeQuote(s: string): string {
  return String(s || "").replace(/[\s"“”'‘’「」『』《》，。,.!！?？:：;；、—\-…]/g, "");
}

/**
 * 摘句是否真的出自原文（v3.70.0 · 候选 4）。
 * 模型给的依据像「原文」，可能是编的；这里把依据与 buildGenderEvidence(sheet) 的原文逐字比对。
 * 省略号/破折号隔开的多段摘句，每一段（≥2 字）都要能在原文里找到。
 */
export function evidenceFromSource(evidence: string, source: string): boolean {
  const src = squeezeQuote(source);
  const raw = String(evidence || "");
  const parts = raw.split(/(?:…+|\.{3,}|——+|\n+)/).map(squeezeQuote).filter((p) => p.length >= 2);
  const probes = parts.length ? parts : [squeezeQuote(raw)];
  if (!probes.length) return false;
  return probes.every((p) => p.length >= 2 && src.includes(p));
}

function text(v: unknown, max = 400): string {
  let s = "";
  if (typeof v === "string") s = v;
  else if (typeof v === "number" && Number.isFinite(v)) s = String(v);
  else if (Array.isArray(v)) s = v.map((x) => text(x, max)).filter(Boolean).join("、");
  else if (v && typeof v === "object") s = text((v as Record<string, unknown>).text ?? (v as Record<string, unknown>).relation ?? (v as Record<string, unknown>).name, max);
  return s.replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * 从档案里摘出能判断性别的已有事实，供一次轻核对使用。
 * 不把整份长传都塞进去：姓名/身份/称谓/外貌/性格/说话/关系，加最近的自述与旁白摘录。
 */
export function buildGenderEvidence(sheet: Record<string, unknown> | null | undefined): string {
  const s = (sheet && typeof sheet === "object" ? sheet : {}) as Record<string, unknown>;
  const lines: string[] = [];
  const add = (label: string, v: unknown, max = 400) => {
    const t = text(v, max);
    if (t) lines.push(`${label}：${t}`);
  };
  add("姓名", s.name, 40);
  add("身份", s.role, 60);
  add("称谓/头衔", s.title, 80);
  add("年龄", s.age, 40);
  add("外貌", s.appearance, 260);
  add("性格", s.personality, 180);
  add("说话方式", s.speech, 180);
  add("关系", s.relations, 300);
  add("势力", s.faction, 80);
  add("背景", s.background, 360);
  add("备注", s.notes, 240);
  add("近来自述", s.memory, 520);
  if (Array.isArray(s.experiences)) {
    const rows = s.experiences.slice(-2).map((x) => text(x, 240)).filter(Boolean);
    if (rows.length) lines.push(`经历：${rows.join(" / ")}`);
  }
  if (Array.isArray(s.biography)) {
    const rows = s.biography.slice(-1).map((x) => text(x, 260)).filter(Boolean);
    if (rows.length) lines.push(`小传：${rows.join(" / ")}`);
  }
  if (Array.isArray(s.witnessed)) {
    const rows = s.witnessed.slice(-2).map((x) => text(x, 320)).filter(Boolean);
    if (rows.length) lines.push(`正文旁白（最近两段）：${rows.join(" / ")}`);
  }
  if (Array.isArray(s.chapters)) {
    const rows = s.chapters.slice(-1).map((x) => text(x, 220)).filter(Boolean);
    if (rows.length) lines.push(`传记摘录：${rows.join(" / ")}`);
  }
  return lines.join("\n").slice(0, 2400);
}

export function buildGenderInferencePrompt(sheet: Record<string, unknown> | null | undefined): { system: string; user: string } {
  const system = [
    "你是严谨的角色档案核对员。只依据档案里已经写明的事实，判断这个角色的性别是 男、女、其他 还是 未知。",
    "必须遵守：",
    "1. 先看明确的称谓、他人称呼、代词、亲属/伴侣关系、外貌描写与人物自述（如：老奴、汉子、少年、姑娘、娘子、父亲、母亲、夫君、妻子、他、她）。",
    "2. 代词必须看清指代的是谁：正文旁白里的「她」若指的是另一个女人，不能算这个角色的依据。",
    "3. 只有名字读音、或单凭职业/身份刻板印象，不足以确认时，写「未知」并把 confidence 写 low。",
    "4. 信息互相矛盾、或只出现中性称呼时，也写「未知」/low，不要猜。",
    "5. evidence 必须照抄含明确性别/称谓线索的原文（如：老奴、他、她（须看清指代的就是该角色）、汉子、姑娘、少年、少女、夫君、妻子）。绝不能拿「抱着旧册」「敲了两下」这类中性动作当依据——找不到这样的原文就写「未知」/low 并留空 evidence。",
    "6. 不改写档案，不编造原文里没有的事实。",
    "只输出严格 JSON，不要解释、不要代码围栏：",
    '{"gender":"男|女|其他|未知","confidence":"high|medium|low","evidence":"档案中的原文依据（一句话）"}',
  ].join("\n");
  const user = `【角色档案（只读）】\n${buildGenderEvidence(sheet) || "（档案为空）"}\n\n请给出核对结论。`;
  return { system, user };
}

export function parseGenderInference(raw: string, source?: string): GenderInference {
  const src = String(raw ?? "").trim();
  if (!src) return { gender: "", confidence: "low", evidence: "", reason: "empty", accepted: false };
  let obj: Record<string, unknown> | null = null;
  try {
    const cleaned = src.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>;
  } catch {
    const m = src.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const parsed = JSON.parse(m[0]);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>;
      } catch { /* 下面按未解析处理 */ }
    }
  }
  if (!obj) return { gender: "", confidence: "low", evidence: "", reason: "unparsed", accepted: false };
  const gender = normalizeGender(obj.gender ?? obj.sex);
  const confidence = normalizeGenderConfidence(obj.confidence);
  const evidence = text(obj.evidence ?? obj.reason ?? obj.basis, 180);
  const clue = hasGenderClue(evidence);
  // 候选 4：给了原文底稿时，摘句必须真的能在原文里找到（编造的摘句过不了门槛）。
  const inSource = source === undefined ? true : evidenceFromSource(evidence, source);
  const accepted = (gender === "男" || gender === "女") && confidence !== "low" && evidence.length >= 2 && clue && inSource;
  let reason: string | undefined;
  if (!accepted) {
    reason = gender !== "男" && gender !== "女" ? "undetermined"
      : confidence === "low" ? "low_confidence"
      : evidence.length < 2 ? "no_evidence"
      : !clue ? "no_gender_clue"
      : "evidence_not_in_source";
  }
  return {
    gender,
    confidence,
    evidence,
    ...(reason ? { reason } : {}),
    accepted,
  };
}

/** 写回前最后一道门：只有男/女、高/中置信、带原文依据（且给出的底稿里真能找到这句）才自动落账。 */
export function acceptedGender(
  inf: (Pick<GenderInference, "gender" | "confidence" | "evidence"> & { accepted?: boolean }) | null | undefined,
  source?: string,
): "男" | "女" | "" {
  if (!inf) return "";
  if (inf.gender !== "男" && inf.gender !== "女") return "";
  if (normalizeGenderConfidence(inf.confidence) === "low") return "";
  if (text(inf.evidence, 180).length < 2) return "";
  if (!hasGenderClue(inf.evidence)) return "";
  if (inf.accepted === false) return "";
  if (source !== undefined && !evidenceFromSource(inf.evidence, source)) return "";
  return inf.gender;
}
