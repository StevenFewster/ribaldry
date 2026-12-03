/** Matches https://jsonplaceholder.typicode.com/posts. Passes. */
export interface Post {
  userId: number;
  id: number;
  title: string;
  body: string;
}

/** Body for POST /posts. */
export interface NewPost {
  userId: number;
  title: string;
  body: string;
}
