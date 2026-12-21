/** 影片资料，只保留来源明确提供的字段。 */
export interface MediaFacts {
  countries?: string[];
  languages?: string[];
  runtime?: string;
  releaseDate?: string;
  aliases?: string[];
  directors?: string[];
  writers?: string[];
  certification?: string;
}
export const MEDIA_FACT_KEYS = ['countries', 'languages', 'runtime', 'releaseDate', 'aliases', 'directors', 'writers', 'certification'] as const;
