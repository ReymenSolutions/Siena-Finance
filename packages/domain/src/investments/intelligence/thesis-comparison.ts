import type { ThesisContent } from './thesis-schemas';
export interface ThesisFieldChange { field: keyof ThesisContent; previous: unknown; next: unknown }
export function compareThesis(previous: ThesisContent, next: ThesisContent): ThesisFieldChange[] {
  return ([...new Set([...Object.keys(previous),...Object.keys(next)])] as (keyof ThesisContent)[]).flatMap((field) => JSON.stringify(previous[field]) === JSON.stringify(next[field]) ? [] : [{ field, previous: previous[field], next: next[field] }]);
}
