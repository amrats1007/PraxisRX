export interface ReportMetricResult {
  value: number | null;
  availability: "available" | "no_denominator";
  denominator: number | null;
  sampleCount: number;
  unknownCount: number;
  excludedCount: number;
}

export interface ReportMetricDefinition {
  id: string;
  application: string;
  source: string;
  period: string;
  unit: string;
  denominator: string;
  exclusions: string;
}

export interface ReportMetadata {
  snapshotAt: string;
  sourceEventSequence: number;
  timezone: "Africa/Cairo";
  scope: "all_matching_rows";
  filters: { from: string; to: string };
  dictionaryVersion: string;
}

export interface ReportContract {
  metricResults?: Record<string, ReportMetricResult>;
  metricDictionary?: ReportMetricDefinition[];
  metadata?: ReportMetadata;
}
