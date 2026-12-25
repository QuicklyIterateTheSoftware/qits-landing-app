/** A Markdown file imported as its text (`with { loader: 'text' }`, the Angular builder's loader). */
declare module '*.md' {
  const text: string;
  export default text;
}
