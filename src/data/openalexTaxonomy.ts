export type OpenAlexDomainName =
  | 'Life Sciences'
  | 'Social Sciences'
  | 'Physical Sciences'
  | 'Health Sciences';

export interface OpenAlexDomainGroup {
  domain: OpenAlexDomainName;
  tagline: string;
  fields: readonly string[];
}

export const OPENALEX_DOMAINS: readonly OpenAlexDomainName[] = [
  'Life Sciences',
  'Social Sciences',
  'Physical Sciences',
  'Health Sciences',
];

export const OPENALEX_TAXONOMY: readonly OpenAlexDomainGroup[] = [
  {
    domain: 'Life Sciences',
    tagline: 'Living systems, genetics, microbiology, pharmacology, and neural circuits',
    fields: [
      'Agricultural and Biological Sciences',
      'Biochemistry, Genetics and Molecular Biology',
      'Immunology and Microbiology',
      'Neuroscience',
      'Pharmacology, Toxicology and Pharmaceutics',
    ],
  },
  {
    domain: 'Social Sciences',
    tagline: 'Human behavior, economics, organizations, decision theory, and culture',
    fields: [
      'Arts and Humanities',
      'Business, Management and Accounting',
      'Decision Sciences',
      'Economics, Econometrics and Finance',
      'Psychology',
      'Social Sciences',
    ],
  },
  {
    domain: 'Physical Sciences',
    tagline: 'Computing, matter, energy systems, earth climate, engineering, and mathematics',
    fields: [
      'Chemical Engineering',
      'Chemistry',
      'Computer Science',
      'Earth and Planetary Sciences',
      'Energy',
      'Engineering',
      'Environmental Science',
      'Materials Science',
      'Mathematics',
      'Physics and Astronomy',
    ],
  },
  {
    domain: 'Health Sciences',
    tagline: 'Clinical medicine, diagnostics, public health, nursing, dentistry, and veterinary',
    fields: [
      'Dentistry',
      'Health Professions',
      'Medicine',
      'Nursing',
      'Veterinary',
    ],
  },
];

export const OPENALEX_26_FIELDS: readonly string[] = OPENALEX_TAXONOMY.flatMap(
  (group) => group.fields
);

export const FIELD_TO_OPENALEX_DOMAIN: Record<string, OpenAlexDomainName> = (() => {
  const map: Record<string, OpenAlexDomainName> = {};
  for (const group of OPENALEX_TAXONOMY) {
    map[group.domain.toLowerCase()] = group.domain;
    for (const field of group.fields) {
      map[field.toLowerCase()] = group.domain;
    }
  }
  // Legacy & sub-discipline aliases
  map['ai & ml'] = 'Physical Sciences';
  map['clean energy & batteries'] = 'Physical Sciences';
  map['electrochemical energy storage'] = 'Physical Sciences';
  map['climate science'] = 'Physical Sciences';
  map['physics'] = 'Physical Sciences';
  map['biotech'] = 'Life Sciences';
  map['biotechnology & synthetic biology'] = 'Life Sciences';
  map['economics'] = 'Social Sciences';
  map['machine learning'] = 'Physical Sciences';
  map['quantum computing'] = 'Physical Sciences';
  map['earth & planetary sciences'] = 'Physical Sciences';
  map['climate & earth science'] = 'Physical Sciences';
  return map;
})();

const LEGACY_TO_OPENALEX_FIELD: Record<string, string> = {
  'ai & ml': 'Computer Science',
  'clean energy & batteries': 'Energy',
  'electrochemical energy storage': 'Energy',
  'climate science': 'Environmental Science',
  physics: 'Physics and Astronomy',
  biotech: 'Biochemistry, Genetics and Molecular Biology',
  'biotechnology & synthetic biology': 'Biochemistry, Genetics and Molecular Biology',
  economics: 'Economics, Econometrics and Finance',
};

const OPENALEX_FIELD_TO_LEGACY_ALIASES: Record<string, readonly string[]> = {
  'computer science': ['AI & ML', 'Computer Science'],
  energy: ['Clean Energy & Batteries', 'Energy'],
  'environmental science': ['Climate Science', 'Environmental Science'],
  'earth and planetary sciences': ['Climate Science', 'Earth and Planetary Sciences'],
  'physics and astronomy': ['Physics', 'Physics and Astronomy'],
  'biochemistry, genetics and molecular biology': [
    'Biotech',
    'Biochemistry, Genetics and Molecular Biology',
  ],
  'economics, econometrics and finance': ['Economics', 'Economics, Econometrics and Finance'],
};

/**
 * Resolves any OpenAlex domain, 26-field name, or legacy label to its parent OpenAlex Domain.
 */
export function resolveOpenAlexDomain(label: string): OpenAlexDomainName {
  const clean = (label || '').trim().toLowerCase();
  if (!clean) return 'Physical Sciences';
  const direct = FIELD_TO_OPENALEX_DOMAIN[clean];
  if (direct) return direct;

  if (/medic|clinic|nurs|dent|veterin|health|oncol|cardio|surg/.test(clean)) {
    return 'Health Sciences';
  }
  if (/bio|genet|neuro|immun|microb|pharma|agri|ecolog|cell|protein/.test(clean)) {
    return 'Life Sciences';
  }
  if (/econ|financ|psych|social|humanit|art|history|business|manage|policy|law|decision/.test(clean)) {
    return 'Social Sciences';
  }
  return 'Physical Sciences';
}

/**
 * Normalizes legacy shorthand labels to official OpenAlex field names when applicable.
 */
export function normalizeToOpenAlexField(label: string): string {
  const clean = (label || '').trim();
  if (!clean) return 'Computer Science';
  const mapped = LEGACY_TO_OPENALEX_FIELD[clean.toLowerCase()];
  if (mapped) return mapped;
  const exact26 = OPENALEX_26_FIELDS.find(
    (f) => f.toLowerCase() === clean.toLowerCase()
  );
  if (exact26) return exact26;
  const exactDomain = OPENALEX_DOMAINS.find(
    (d) => d.toLowerCase() === clean.toLowerCase()
  );
  if (exactDomain) return exactDomain;
  return clean;
}

/**
 * Expands a selected OpenAlex Domain or Field into all matching labels/aliases
 * for inclusive filtering across both new OpenAlex papers and legacy catalog items.
 */
export function expandDomainOrFieldMatchTerms(filterValue: string): string[] {
  const clean = filterValue.trim();
  if (!clean || clean === 'All') return [];
  const lower = clean.toLowerCase();

  // If filterValue is one of the 4 top-level OpenAlex Domains, match the domain + all its fields + aliases
  const domainGroup = OPENALEX_TAXONOMY.find((g) => g.domain.toLowerCase() === lower);
  if (domainGroup) {
    const terms = new Set<string>([domainGroup.domain.toLowerCase()]);
    for (const f of domainGroup.fields) {
      terms.add(f.toLowerCase());
      const aliases = OPENALEX_FIELD_TO_LEGACY_ALIASES[f.toLowerCase()];
      aliases?.forEach((a) => terms.add(a.toLowerCase()));
    }
    return Array.from(terms);
  }

  const terms = new Set<string>([lower]);
  const canonicalField = LEGACY_TO_OPENALEX_FIELD[lower];
  if (canonicalField) {
    terms.add(canonicalField.toLowerCase());
  }
  const reverseAliases = OPENALEX_FIELD_TO_LEGACY_ALIASES[lower];
  if (reverseAliases) {
    reverseAliases.forEach((a) => terms.add(a.toLowerCase()));
  }
  return Array.from(terms);
}
