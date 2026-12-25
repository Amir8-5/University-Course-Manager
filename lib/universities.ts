export type University = {
  id: string;
  name: string;
  shortName: string;
  aliases: string[];
  /** Strip campus or section suffixes to produce the searchable prefix. */
  prefix?: (normalizedCode: string) => string;
  /** Regex (case-insensitive, global-safe source) matching a course code in syllabus text. */
  codePattern?: RegExp;
};

const UOFT_PREFIX_RE = /^([A-Z]{3}[A-Z0-9]\d{2})([HY]\d)?$/;
const UOFT_CODE_RE = /\b[A-Z]{3}[A-Z0-9]\d{2}\s?(?:[HY][135])?\b/gi;
const DEFAULT_CODE_RE = /\b[A-Z]{2,4}\s?-?\d{3,4}[A-Z]?\b/gi;

/**
 * Fixed list of supported Canadian universities.
 * UofT is first and the default; Ontario universities follow alphabetically,
 * then other major Canadian universities alphabetically.
 *
 * IDs are persisted in `scheme_library.university`: only ever add new IDs,
 * never rename or remove existing ones.
 */
export const UNIVERSITIES = [
  {
    id: "uoft",
    name: "University of Toronto",
    shortName: "UofT",
    aliases: ["UofT", "U of T", "UTSG", "UTM", "UTSC", "Toronto"],
    prefix: (code: string) => {
      const m = UOFT_PREFIX_RE.exec(code);
      return m ? m[1] : code;
    },
    codePattern: UOFT_CODE_RE,
  },
  // Ontario (alphabetical)
  {
    id: "brock",
    name: "Brock University",
    shortName: "Brock",
    aliases: ["Brock", "BU"],
  },
  {
    id: "carleton",
    name: "Carleton University",
    shortName: "Carleton",
    aliases: ["Carleton", "CU"],
  },
  {
    id: "guelph",
    name: "University of Guelph",
    shortName: "Guelph",
    aliases: ["Guelph", "UofG", "U of G"],
  },
  {
    id: "laurier",
    name: "Wilfrid Laurier University",
    shortName: "Laurier",
    aliases: ["Laurier", "WLU"],
  },
  {
    id: "mcmaster",
    name: "McMaster University",
    shortName: "McMaster",
    aliases: ["McMaster", "Mac"],
  },
  {
    id: "ontariotech",
    name: "Ontario Tech University",
    shortName: "Ontario Tech",
    aliases: ["Ontario Tech", "UOIT", "OT"],
  },
  {
    id: "queens",
    name: "Queen's University",
    shortName: "Queen's",
    aliases: ["Queens", "Queen's", "QU"],
  },
  {
    id: "tmu",
    name: "Toronto Metropolitan University",
    shortName: "TMU",
    aliases: ["TMU", "Ryerson", "Toronto Met"],
  },
  {
    id: "uottawa",
    name: "University of Ottawa",
    shortName: "uOttawa",
    aliases: ["uOttawa", "Ottawa", "U of O"],
  },
  {
    id: "uwaterloo",
    name: "University of Waterloo",
    shortName: "Waterloo",
    aliases: ["Waterloo", "UW", "UWaterloo"],
  },
  {
    id: "uwindsor",
    name: "University of Windsor",
    shortName: "Windsor",
    aliases: ["Windsor", "UWindsor"],
  },
  {
    id: "western",
    name: "Western University",
    shortName: "Western",
    aliases: ["Western", "UWO"],
  },
  {
    id: "york",
    name: "York University",
    shortName: "York",
    aliases: ["York", "YU"],
  },
  // Rest of Canada (alphabetical)
  {
    id: "concordia",
    name: "Concordia University",
    shortName: "Concordia",
    aliases: ["Concordia"],
  },
  {
    id: "dalhousie",
    name: "Dalhousie University",
    shortName: "Dalhousie",
    aliases: ["Dalhousie", "Dal"],
  },
  {
    id: "mcgill",
    name: "McGill University",
    shortName: "McGill",
    aliases: ["McGill"],
  },
  {
    id: "sfu",
    name: "Simon Fraser University",
    shortName: "SFU",
    aliases: ["SFU", "Simon Fraser"],
  },
  {
    id: "ualberta",
    name: "University of Alberta",
    shortName: "UAlberta",
    aliases: ["UAlberta", "U of A", "Alberta"],
  },
  {
    id: "ubc",
    name: "University of British Columbia",
    shortName: "UBC",
    aliases: ["UBC", "UBCV", "UBCO"],
  },
  {
    id: "ucalgary",
    name: "University of Calgary",
    shortName: "UCalgary",
    aliases: ["UCalgary", "U of C", "Calgary"],
  },
  {
    id: "umanitoba",
    name: "University of Manitoba",
    shortName: "UManitoba",
    aliases: ["UManitoba", "U of M", "Manitoba"],
  },
  {
    id: "umontreal",
    name: "Université de Montréal",
    shortName: "UdeM",
    aliases: ["UdeM", "Montreal", "Université de Montréal"],
  },
  {
    id: "usask",
    name: "University of Saskatchewan",
    shortName: "USask",
    aliases: ["USask", "U of S", "Saskatchewan"],
  },
  {
    id: "uvic",
    name: "University of Victoria",
    shortName: "UVic",
    aliases: ["UVic", "Victoria"],
  },
] as const satisfies readonly University[];

export type UniversityId = (typeof UNIVERSITIES)[number]["id"];

export const UNIVERSITY_IDS = UNIVERSITIES.map((u) => u.id) as [UniversityId, ...UniversityId[]];

export const DEFAULT_UNIVERSITY_ID: UniversityId = "uoft";

const BY_ID = new Map<string, University>(UNIVERSITIES.map((u) => [u.id, u]));

export function isUniversityId(value: string): value is UniversityId {
  return BY_ID.has(value);
}

export function getUniversity(id: string | null | undefined): University {
  if (id && BY_ID.has(id)) return BY_ID.get(id)!;
  return UNIVERSITIES[0];
}

export function universityCodePattern(id: UniversityId): RegExp {
  const u = getUniversity(id);
  const base = u.codePattern ?? DEFAULT_CODE_RE;
  return new RegExp(base.source, "gi");
}

export function filterUniversities(query: string): readonly University[] {
  const q = query.trim().toLowerCase();
  if (!q) return UNIVERSITIES;
  return UNIVERSITIES.filter(
    (u) =>
      u.name.toLowerCase().includes(q) ||
      u.shortName.toLowerCase().includes(q) ||
      u.id.includes(q) ||
      u.aliases.some((a) => a.toLowerCase().includes(q)),
  );
}

const STORAGE_KEY = "cm-university";

export function loadSavedUniversity(): UniversityId {
  if (typeof window === "undefined") return DEFAULT_UNIVERSITY_ID;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw && isUniversityId(raw)) return raw;
  } catch {
    // ignore storage access errors
  }
  return DEFAULT_UNIVERSITY_ID;
}

export function saveUniversity(id: UniversityId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // ignore storage access errors
  }
}
