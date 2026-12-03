/**
 * DELIBERATELY WRONG. JSONPlaceholder returns
 * `{ userId: number, id: number, title: string, completed: boolean }`.
 *
 * ngx-type-drift reports two mismatches when this is compared to GET /todos/1:
 *   /completed  expected string, got boolean
 *   /dueDate    missing required property
 */
export interface Todo {
  userId: number;
  id: number;
  title: string;
  completed: string; // ← should be boolean
  dueDate: string; // ← the API has no such field
}
