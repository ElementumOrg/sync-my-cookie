declare const __GITHUB_CLIENT_ID__: string;

declare module '*.module.scss' {
  const classes: { [name: string]: string };
  export default classes;
}
