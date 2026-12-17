export type Severity = 'high' | 'medium' | 'low';

export type Citation = {
  doc: string;
  line: number;
  quote: string;
  verified?: boolean;
};

export type Finding = {
  severity: Severity;
  type: string;
  title: string;
  detail: string;
  citations: Citation[];
};

export type AuditReport = {
  summary: string;
  findings: Finding[];
};

export type CitationCheck = {
  total: number;
  verified: number;
  unverified: number;
};

export type ChatUsage = {
  promptTokens?: number;
  completionTokens?: number;
} | null;

export type AuditMeta = {
  model: string;
  docs: { name: string; lines: number; chars: number }[];
  chars: number;
  approxInputTokens: number;
  usage: ChatUsage;
  elapsedMs: number;
  attempts: number;
  citationCheck: CitationCheck;
  truncated?: boolean;
};

export type AuditResponse = { report: AuditReport; meta: AuditMeta };

export type SampleFile = { name: string; content: string };
