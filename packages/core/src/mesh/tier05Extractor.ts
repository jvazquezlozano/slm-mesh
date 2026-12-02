/**
 * Tier 0.5 · Single-Pass Pointer-Slicing Extraction (0% Substring / Digit Drift)
 * Inspired by single-pass ONNX INT8 encoders (e.g. GLiNER-RelEx) + Neuro-Symbolic rule graduation:
 * - Every extracted span carries exact [start..end] offsets sliced from the raw input string,
 *   mathematically guaranteeing `input.slice(span.start, span.end) === span.text`.
 * - Auditable symbolic rules can evaluate extracted spans in <1-25 ms on CPU without waking
 *   a generative Tier 1 SLM.
 */

export interface ExtractedSpan {
  label: string;
  text: string;
  start: number;
  end: number;
  score: number;
}

export interface PatternEntitySpec {
  label: string;
  pattern: string;
  flags?: string;
}

export interface SinglePassExtractor {
  readonly id: string;
  extract(input: string, labels?: string[]): Promise<ExtractedSpan[]>;
}

/**
 * Zero-dependency declarative pointer-slicing extractor.
 * Never re-synthesizes digits or tokens; always slices exact offsets from the original string.
 */
export class DeclarativeSpanExtractor implements SinglePassExtractor {
  readonly id: string;
  private readonly specs: Array<{ label: string; regex: RegExp }>;

  constructor(specs: PatternEntitySpec[], id = 'tier05-declarative-slicer') {
    this.id = id;
    this.specs = specs.map((s) => {
      const baseFlags = s.flags ?? 'gi';
      const flags = baseFlags.includes('g') ? baseFlags : `${baseFlags}g`;
      return { label: s.label, regex: new RegExp(s.pattern, flags) };
    });
  }

  async extract(input: string, labels?: string[]): Promise<ExtractedSpan[]> {
    const allowed = labels && labels.length > 0 ? new Set(labels) : null;
    const spans: ExtractedSpan[] = [];

    for (const spec of this.specs) {
      if (allowed && !allowed.has(spec.label)) continue;
      spec.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = spec.regex.exec(input)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (end <= start) {
          spec.regex.lastIndex++;
          continue;
        }
        // Strict pointer-slicing invariant: slice directly from original input (0% mutation)
        const text = input.slice(start, end);
        spans.push({ label: spec.label, text, start, end, score: 1.0 });
      }
    }

    spans.sort((a, b) => a.start - b.start || a.end - b.end);
    return spans;
  }
}

export interface SymbolicCondition {
  label: string;
  operator: 'exists' | 'missing' | 'equals' | 'contains' | 'lt' | 'lte' | 'gt' | 'gte';
  value?: string | number;
}

export interface SymbolicRuleSpec {
  id: string;
  description: string;
  /** All conditions must hold (logical AND) over Tier 0.5 extracted spans. */
  all: SymbolicCondition[];
  /** Output JSON returned directly when this graduated symbolic rule fires. */
  output: Record<string, unknown>;
}

function extractFirstNumber(raw: string): number | null {
  const m = raw.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

export function evaluateSymbolicRule(
  rule: SymbolicRuleSpec,
  spans: ExtractedSpan[],
): { matched: boolean; matchedSpans: ExtractedSpan[] } {
  const matchedSpans: ExtractedSpan[] = [];

  for (const cond of rule.all) {
    const byLabel = spans.filter((s) => s.label === cond.label);
    if (cond.operator === 'missing') {
      if (byLabel.length > 0) return { matched: false, matchedSpans: [] };
      continue;
    }
    if (cond.operator === 'exists') {
      if (byLabel.length === 0) return { matched: false, matchedSpans: [] };
      matchedSpans.push(...byLabel);
      continue;
    }
    if (byLabel.length === 0) return { matched: false, matchedSpans: [] };

    const hit = byLabel.find((s) => {
      if (cond.operator === 'equals') {
        return s.text.toLowerCase() === String(cond.value ?? '').toLowerCase();
      }
      if (cond.operator === 'contains') {
        return s.text.toLowerCase().includes(String(cond.value ?? '').toLowerCase());
      }
      const num = extractFirstNumber(s.text);
      const target = typeof cond.value === 'number' ? cond.value : Number(cond.value);
      if (num === null || Number.isNaN(target)) return false;
      if (cond.operator === 'lt') return num < target;
      if (cond.operator === 'lte') return num <= target;
      if (cond.operator === 'gt') return num > target;
      if (cond.operator === 'gte') return num >= target;
      return false;
    });

    if (!hit) return { matched: false, matchedSpans: [] };
    matchedSpans.push(hit);
  }

  return { matched: true, matchedSpans };
}

/**
 * Optional pluggable adapter slot for single-pass ONNX INT8 encoders (e.g. GLiNER / GLiNER-RelEx).
 * Lazily checks for `onnxruntime-node` only when instantiated for real ONNX inference.
 */
export class OnnxSinglePassExtractor implements SinglePassExtractor {
  readonly id: string;
  readonly modelPath: string;

  constructor(options: { id?: string; modelPath: string }) {
    this.id = options.id ?? 'onnx-int8-gliner';
    this.modelPath = options.modelPath;
  }

  async extract(_input: string, _labels?: string[]): Promise<ExtractedSpan[]> {
    try {
      const pkg = 'onnxruntime-node';
      await import(pkg);
    } catch {
      throw new Error(
        `OnnxSinglePassExtractor requires optional dependency "onnxruntime-node" and an ONNX INT8 model at "${this.modelPath}". ` +
          `Install once with: npm install onnxruntime-node (or use DeclarativeSpanExtractor for zero-download Tier 0.5 slicing).`,
      );
    }
    throw new Error(
      `ONNX model session execution for "${this.modelPath}" requires tokenizer/span-decoder mapping for the selected GLiNER export.`,
    );
  }
}
