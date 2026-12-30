import io

root = r"C:\Users\Administrator\Desktop\agent program\storyloom-ai"

# 1) TownSandbox: restore missing interfaces + AvatarImg
p = root + r"\src\components\game\saga\TownSandbox.tsx"
s = io.open(p, encoding="utf-8").read()
anchor = 'import {\n  API_VENUE_MAP,'
restore = '''interface TownCard {
  name: string;
  isSelf: boolean;
  title: string;
  role: string;
  faction?: string;
  gender: "female" | "male";
  bio: string;
  townVenue?: string;
  isTownNpc: boolean;
  forSale: boolean;
  slavePrice?: number;
  arenaRank?: string;
  imprisoned: boolean;
  dead: boolean;
  axes: { affection: number; trust: number; desire: number; fear: number };
  avatarUrl: string;
}

interface TownLogItem {
  id: string;
  venue: string;
  round: number;
  actor: string;
  target: string;
  summary: string;
  visibility: "secret" | "witnessed" | "public";
  at: string;
}

interface TownData {
  sagaId: string;
  me: string;
  round: number;
  currentPlace: string;
  presentNames: string[];
  journey: { from: string; to: string; totalLegs: number; remainingLegs: number; legIndex: number; phrase: string } | null;
  wallet: { amount: number; currency: string };
  attitude: { enforcementAttention: number; levelLabel: string; fearSpread: number };
  prisonerCount: number;
  prisonerNames: string[];
  cards: TownCard[];
  capsules: TownLogItem[];
  partyMembers?: string[];
  partyBuffs?: Array<{ id: string; label: string; uses: number }>;
  meStatus?: {
    tags: string[];
    stats: { corruption: number; sexPartners: number; exposureCount: number };
    nude: boolean;
    gagged: boolean;
    spreader: boolean;
    clothing?: string[];
    restraints?: string[];
    hp?: number | null;
    spirit?: number | null;
    mood?: string;
  };
  meRepute?: { fame: number; fameTier: string; corruption: number; corruptionTier: string };
}

function AvatarImg({ url, name }: { url: string; name: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [url]);
  return (
    <>
      <span>{(name || "?").slice(0, 1)}</span>
      {!bad && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} onError={() => setBad(true)} />
      )}
    </>
  );
}

'''
assert anchor in s
if "interface TownCard" not in s:
    s = s.replace(anchor, restore + anchor, 1)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)

# 2) courtyard route: event kinds and log literal
p2 = root + r"\src\app\api\game\world\courtyard\route.ts"
t = io.open(p2, encoding="utf-8").read()
t = t.replace('kind: "source"', 'kind: "panel"')
t = t.replace('log: [...cur.log, { at: Date.now(), round: useRound, kind: "quest", text: `新支线：${gen.quest.title}` }].slice(-40),',
              'log: [...cur.log, { at: Date.now(), round: useRound, kind: "quest" as const, text: `新支线：${gen.quest.title}` }].slice(-40),')
io.open(p2, "w", encoding="utf-8", newline="\n").write(t)

# 3) arena.ts: remove impossible guard-tier comparison
p3 = root + r"\src\core\game\arena.ts"
a = io.open(p3, encoding="utf-8").read()
old = '''  if (choice.kind === "guard") {
    return tier === "guard"
      ? `${atk}收势护住要害，把门户守得严严实实。`
      : `${atk}${mood}，双臂一沉摆出架势，先把门户守住，等${def}先动。`;
  }'''
new = '''  if (choice.kind === "guard") {
    return `${atk}${mood}，双臂一沉摆出架势，先把门户守住，等${def}先动。`;
  }'''
assert old in a
a = a.replace(old, new)
io.open(p3, "w", encoding="utf-8", newline="\n").write(a)

# 4) courtyard.test.ts: fix typed fixture
p4 = root + r"\src\core\game\courtyard.test.ts"
c = io.open(p4, encoding="utf-8").read()
c = c.replace('  acceptHandover,\n  emptyCourtyardState,', '  acceptHandover,\n  emptyCourtyardState,\n  type CourtyardState,')
c = c.replace('    const base = { ...emptyCourtyardState({ name: "周伯", role: "受托人" }), stage: "settled" as const };',
              '    const base: CourtyardState = { ...emptyCourtyardState({ name: "周伯", role: "受托人" }), stage: "settled" };')
c = c.replace('    const base = { ...emptyCourtyardState(), stage: "settled" as const };',
              '    const base: CourtyardState = { ...emptyCourtyardState(), stage: "settled" };')
io.open(p4, "w", encoding="utf-8", newline="\n").write(c)
print("patched all")
