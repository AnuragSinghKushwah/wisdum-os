/**
 * Words and phrases that make writing sound machine-made (ADR 0024). Each has a short label for the
 * author and a pattern that also catches its other forms ("delves", "delving"). Patterns are matched
 * case-insensitively. Ordinary words with a real meaning ("landscape", "unlock") are only caught in
 * the stock phrases models build from them.
 *
 * A phrase is skipped when the author's own samples or the draft's source use it, so a trader's
 * "leverage" or a source that says "robust" is never flagged.
 */
export interface SlopPhrase {
  readonly label: string;
  readonly pattern: RegExp;
}

function phrase(label: string, source: string): SlopPhrase {
  return { label, pattern: new RegExp(`\\b(?:${source})\\b`, 'giu') };
}

export const SLOP_PHRASES: readonly SlopPhrase[] = [
  phrase('delve', 'delv(?:e|es|ed|ing)'),
  phrase(
    "in today's fast-paced world",
    "in today['’]?s (?:fast[- ]paced|ever[- ]changing|rapidly evolving|digital|modern) (?:world|landscape|age|era)",
  ),
  phrase('in a world where', 'in a world where'),
  phrase('game-changer', 'game[- ]chang(?:er|ers|ing)'),
  phrase('unleash', 'unleash(?:es|ed|ing)?'),
  phrase(
    'unlock the power',
    'unlock(?:s|ed|ing)? (?:the|your|its|their) (?:full )?(?:power|potential|secrets?)',
  ),
  phrase('harness the power', 'harness(?:es|ed|ing)? the power'),
  phrase("let's dive in", "(?:let['’]?s|we['’]ll) dive (?:in|into|deep)"),
  phrase('deep dive', 'deep[- ]dive'),
  phrase('elevate your', 'elevat(?:e|es|ing) (?:your|the|our)'),
  phrase('seamless', 'seamless(?:ly)?'),
  phrase('robust', 'robust'),
  phrase('leverage', 'leverag(?:e|es|ed|ing)'),
  phrase('tapestry', 'tapestry'),
  phrase(
    'the landscape',
    "(?:today['’]?s|ever[- ]changing|evolving|digital|competitive|modern) landscape",
  ),
  phrase('navigate the complexities', 'navigat(?:e|es|ing) the (?:complexities|intricacies)'),
  phrase('in the realm of', 'the realm of'),
  phrase('embark on a journey', 'embark(?:s|ed|ing)? on (?:a|this|your|an exciting) journey'),
  phrase('a testament to', 'a testament to'),
  phrase('plays a crucial role', 'plays? an? (?:crucial|pivotal|vital|key) role'),
  phrase('pivotal', 'pivotal'),
  phrase('ever-evolving', 'ever[- ]evolving'),
  phrase('cutting-edge', 'cutting[- ]edge'),
  phrase('revolutionize', 'revolutioni[sz](?:e|es|ed|ing)'),
  phrase('supercharge', 'supercharg(?:e|es|ed|ing)'),
  phrase('unparalleled', 'unparalleled'),
  phrase('meticulous', 'meticulous(?:ly)?'),
  phrase('holistic', 'holistic(?:ally)?'),
  phrase('synergy', 'synerg(?:y|ies|ize|ise)'),
  phrase('paradigm shift', 'paradigm shift'),
  phrase('empower', 'empower(?:s|ed|ing|ment)?'),
  phrase('moreover', 'moreover'),
  phrase('furthermore', 'furthermore'),
  phrase('in conclusion', 'in conclusion'),
  phrase(
    'it is important to note',
    "it(?:['’]s| is) (?:important|worth|crucial) (?:to )?(?:note|noting|mention|mentioning|remember)",
  ),
  phrase('I hope this helps', 'i hope this helps'),
  phrase('look no further', 'look no further'),
  phrase('without further ado', 'without further ado'),
  phrase('buckle up', 'buckle up'),
  phrase('secret sauce', 'secret sauce'),
  phrase('let that sink in', 'let that sink in'),
  phrase("whether you're a beginner or", "whether you['’]re an? [\\p{L}-]+ or an? [\\p{L}-]+"),
];
