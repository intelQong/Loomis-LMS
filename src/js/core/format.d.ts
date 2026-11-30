export function addMonths(isoDate: string, n: number): string;
export function splitPlan(total: number, count: number, firstDue: string): Array<{
  dueDate: string;
  amount: number;
}>;
