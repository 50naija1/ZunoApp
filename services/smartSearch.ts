export type SearchService = { name: string; categorySlug: string; emoji?: string };
export type SearchCategory = { slug: string; label: string; icon?: string; services?: any[] };
export type SearchHit = {
  kind: "service" | "category";
  name: string;
  categorySlug: string;
  categoryLabel: string;
  emoji?: string;
  score: number;
};

export const norm = (s: unknown) =>
  typeof s === "string"
    ? s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/&/g, " and ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim()
    : "";

const STOP = new Set([
  "i","need","needs","a","an","the","to","my","me","want","looking","for","please","find","get",
  "some","someone","who","can","fix","repair","service","services","technician","expert","guy",
  "man","person","professional","help","with","of","and","is","are","not","working","near","cheap",
]);

// [phrases the customer might type, fragments of the service NAME they point to]
const SYNONYMS: [string[], string[]][] = [
  [["ac","a c","aircon","air con","air conditioner","air conditioning","split unit","not cooling room"], ["ac technician"]],
  [["light","lights","wiring","socket","sockets","short circuit","nepa","power","bulb","breaker","trip","tripping","db box","sparking","no light","light off"], ["electrician"]],
  [["leak","leaking","pipe","pipes","tap","taps","toilet","sink","wc","drain","blocked","water closet","flush","shower"], ["plumber"]],
  [["gen","genset","generator","gen not starting","sound maker"], ["generator"]],
  [["fridge","freezer","refrigerator","not cooling"], ["refrigerator"]],
  [["washer","washing","washing machine","laundry machine"], ["washing machine"]],
  [["tv","television","bracket","wall mount","mount tv"], ["tv mounting","electronics"]],
  [["phone","laptop","computer","screen","pc","macbook","iphone"], ["computer"]],
  [["wifi","wi fi","router","internet","network","lan","cable"], ["networking"]],
  [["cctv","camera","cameras","alarm","security","surveillance"], ["cctv"]],
  [["solar","inverter","battery","batteries","panel","panels"], ["inverter"]],
  [["borehole","water pump","pumping","water tank","water supply"], ["borehole"]],
  [["roof","roofing","zinc","leaking roof","rafters"], ["roof"]],
  [["ceiling","pop","p o p","false ceiling"], ["pop ceiling"]],
  [["block","bricks","brick","plaster","plastering","cement","concrete","fence"], ["masonry"]],
  [["window","windows","glass","aluminium","aluminum","sliding door","shower door"], ["aluminium"]],
  [["sofa","couch","chair","chairs","cushion","seat cover"], ["upholstery"]],
  [["cloth","clothes","sew","sewing","dress","fashion","aso ebi","fabric","alteration"], ["tailoring"]],
  [["makeup","make up","gele","bridal makeup","beat face"], ["makeup"]],
  [["haircut","barber","braid","braids","hair","wig","locs","salon"], ["hair"]],
  [["event","party","wedding","decor","balloons","backdrop"], ["event decorator"]],
  [["photo","photos","pictures","photoshoot","shoot"], ["photography"]],
  [["video","videos","film","drone","coverage"], ["videography"]],
  [["food","cook","chef","catering","small chops","buffet","jollof"], ["catering"]],
  [["lesson","lessons","teacher","tutor","tutoring","homework","exam","waec","jamb"], ["tutoring"]],
  [["roach","roaches","cockroach","cockroaches","rat","rats","mosquito","mosquitoes","bedbug","bed bugs","pest","termite","termites","ants","spray","fumigate"], ["fumigation"]],
  [["lock","locks","key","keys","locked out","lost key","door lock"], ["locksmith"]],
  [["paint","painting","wall","walls","emulsion"], ["painter"]],
  [["tile","tiles","tiling","floor","floors","screeding"], ["tiler"]],
  [["wood","furniture","wardrobe","cabinet","cabinets","bed","bed frame","door","doors","shelf","kitchen cabinet"], ["carpenter"]],
  [["clean","cleaning","house cleaning","deep clean","laundry","mopping","post construction"], ["cleaner"]],
  [["office","office cleaning","commercial cleaning"], ["office cleaning"]],
  [["car","engine","brake","brakes","mechanic","vulcanizer","tyre","tire","gearbox","suspension","car ac"], ["auto mechanic"]],
  [["weld","welding","burglary","burglar proof","iron gate","gate","iron","railing","rails"], ["welder"]],
  [["move","moving","relocation","relocate","packing","truck","movers","house move"], ["moving"]],
  [["garden","gardener","lawn","grass","flowers","hedge","landscaping","trim"], ["gardener"]],
  [["microwave","oven"], ["microwave"]],
  [["install","installation","appliance","dispenser","cooker","cooker hood"], ["appliance install"]],
  [["interior","curtain","curtains","blinds","room design","decoration"], ["interior decor"]],
];

function lev(a: string, b: string) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** Pulls an LGA/area out of text like "electrician in Lekki". */
export function extractLocation(query: string, cities: string[]) {
  const q = norm(query);
  let lga: string | undefined;
  for (const c of cities || []) {
    const n = norm(c);
    if (n && ` ${q} `.includes(` ${n} `) && (!lga || n.length > norm(lga).length)) lga = c;
  }
  let text = q;
  if (lga) {
    text = ` ${q} `.replace(` ${norm(lga)} `, " ").replace(/\s+/g, " ").trim()
      .replace(/\b(in|at|near|around|within)$/, "").trim();
  }
  return { lga, text };
}

export function smartSearch(
  query: string,
  services: SearchService[],
  categories: SearchCategory[],
  limit = 6
): SearchHit[] {
  const q = norm(query);
  if (q.length < 2) return [];
  const allTokens = q.split(" ");
  let tokens = allTokens.filter(t => !STOP.has(t));
  if (!tokens.length) tokens = allTokens;
  const core = tokens.join(" ");
  const padded = ` ${q} `;
  const last = allTokens[allTokens.length - 1];
  const catLabel = new Map(categories.map(c => [c.slug, c.label]));
  const hits = new Map<string, SearchHit>();
  const push = (h: SearchHit) => {
    const k = `${h.kind}:${norm(h.name)}`;
    const ex = hits.get(k);
    if (!ex || ex.score < h.score) hits.set(k, h);
  };

  for (const svc of services || []) {
    const name = norm(svc.name);
    if (!name) continue;
    const nameTokens = name.split(" ");
    let score = 0;

    // 1) direct name matching
    if (name === core) score = 100;
    else if (name.startsWith(core)) score = 92;
    else if (nameTokens.some(w => w.startsWith(core))) score = 84;
    else if (name.includes(core)) score = 74;
    else {
      // 2) token-level + typo tolerance
      let matched = 0;
      for (const t of tokens) {
        const ok = nameTokens.some(
          w => w === t || (t.length >= 2 && w.startsWith(t)) ||
               (t.length >= 4 && lev(t, w) <= (t.length >= 7 ? 2 : 1))
        );
        if (ok) matched++;
      }
      if (matched > 0) score = 35 + Math.round((35 * matched) / tokens.length);
    }

    // 3) everyday-language synonyms
    for (const [keys, targets] of SYNONYMS) {
      if (!targets.some(t => name.includes(t))) continue;
      if (keys.some(k => padded.includes(` ${k} `))) score = Math.max(score, 80);
      else if (last.length >= 3 && keys.some(k => k.startsWith(last))) score = Math.max(score, 62);
    }

    if (score >= 40) {
      push({
        kind: "service",
        name: svc.name,
        categorySlug: svc.categorySlug,
        categoryLabel: catLabel.get(svc.categorySlug) || "",
        emoji: svc.emoji,
        score,
      });
    }
  }

  // 4) whole categories
  for (const c of categories || []) {
    const label = norm(c.label);
    let score = 0;
    if (label === core) score = 88;
    else if (label.startsWith(core) || label.split(" ").some(w => w.startsWith(core))) score = 66;
    else if (label.includes(core)) score = 60;
    if (score) push({ kind: "category", name: c.label, categorySlug: c.slug, categoryLabel: c.label, score });
  }

  return [...hits.values()]
    .sort((a, b) => b.score - a.score || (a.kind === "service" ? -1 : 1))
    .slice(0, limit);
}