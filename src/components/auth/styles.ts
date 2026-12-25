// Classes compartilhadas por login e cadastro. Cores sempre pelos tokens de globals.css.
const ring = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";

export const authStyles = {
  box: "w-full max-w-[400px]",
  title: "text-3xl font-semibold tracking-tight text-[var(--text)] font-[family-name:var(--font-auth-display)]",
  subtitle: "mt-2 text-base text-[var(--muted)]",
  label: "mb-1.5 block text-sm font-medium text-[var(--text)]",
  input: `min-h-12 w-full rounded-xl border border-[var(--line2)] bg-[var(--bg2)] px-4 py-3 text-base text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] ${ring}`,
  eye: `absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-[var(--muted)] hover:text-[var(--text)] ${ring}`,
  fieldError: "mt-1.5 text-sm text-[var(--bad)]",
  alert: "rounded-xl border border-[var(--bad)] bg-[var(--bad-soft)] px-4 py-3 text-sm text-[var(--text)]",
  help: "mt-1.5 text-sm text-[var(--muted)]",
  submit: `min-h-12 w-full cursor-pointer rounded-full bg-[var(--accent)] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent2)] disabled:cursor-not-allowed disabled:opacity-60 ${ring}`,
  footer: "mt-8 text-center text-sm text-[var(--muted)]",
  link: `rounded font-semibold text-[var(--accent)] underline-offset-4 hover:underline ${ring}`,
};
