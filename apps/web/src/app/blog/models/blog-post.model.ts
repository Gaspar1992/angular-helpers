export interface BlogPost {
  slug: string;
  title: string;
  publishedAt: string;
  tags: string[];
  excerpt: string;
  readingTimeMinutes?: number;
  package?: string;
}
