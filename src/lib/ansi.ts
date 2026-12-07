// Terminal output → HTML. Handles the SGR colours most tools print (16
// colours, bright, bold, dim, italic, underline, 256 and true colour) and drops
// every other escape sequence. Colours map to the theme's own tokens.

const BASE = [
  "var(--muted)",
  "var(--red)",
  "var(--green)",
  "var(--yellow)",
  "var(--blue)",
  "var(--magenta)",
  "color-mix(in oklab, var(--blue) 50%, var(--green))",
  "var(--foreground)",
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function xterm256(n: number): string {
  if (n < 8) return BASE[n];
  if (n < 16) return BASE[n - 8];
  if (n >= 232) {
    const v = 8 + (n - 232) * 10;
    return `rgb(${v},${v},${v})`;
  }
  const i = n - 16;
  const c = (x: number) => (x ? 55 + x * 40 : 0);
  return `rgb(${c(Math.floor(i / 36))},${c(Math.floor(i / 6) % 6)},${c(i % 6)})`;
}

export const hasAnsi = (s: string) => s.includes("\x1b[");

export function ansiToHtml(input: string): string {
  // Carriage-return progress lines: keep what was drawn last.
  const text = input.replace(/^.*\r(?!\n)/gm, "");
  let out = "";
  let st: { fg?: string; bg?: string; b?: boolean; d?: boolean; i?: boolean; u?: boolean } = {};
  let open = false;
  const re = /\x1b\[([0-9;]*)m|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const flush = (chunk: string) => {
    if (!chunk) return;
    const css = [
      st.fg && `color:${st.fg}`,
      st.bg && `background:${st.bg}`,
      st.b && "font-weight:600",
      st.d && "opacity:.65",
      st.i && "font-style:italic",
      st.u && "text-decoration:underline",
    ].filter(Boolean);
    out += css.length ? `<span style="${css.join(";")}">${esc(chunk)}</span>` : esc(chunk);
    open = css.length > 0;
  };
  while ((m = re.exec(text))) {
    flush(text.slice(last, m.index));
    last = re.lastIndex;
    if (m[1] === undefined) continue; // not a colour sequence
    const codes = (m[1] || "0").split(";").map(Number);
    for (let k = 0; k < codes.length; k++) {
      const c = codes[k];
      if (c === 0) st = {};
      else if (c === 1) st.b = true;
      else if (c === 2) st.d = true;
      else if (c === 3) st.i = true;
      else if (c === 4) st.u = true;
      else if (c === 22) st.b = st.d = false;
      else if (c === 23) st.i = false;
      else if (c === 24) st.u = false;
      else if (c >= 30 && c <= 37) st.fg = BASE[c - 30];
      else if (c >= 90 && c <= 97) st.fg = BASE[c - 90];
      else if (c === 39) st.fg = undefined;
      else if (c >= 40 && c <= 47) st.bg = `color-mix(in oklab, ${BASE[c - 40]} 30%, transparent)`;
      else if (c === 49) st.bg = undefined;
      else if ((c === 38 || c === 48) && codes[k + 1] === 5) {
        const col = xterm256(codes[k + 2] ?? 7);
        if (c === 38) st.fg = col;
        else st.bg = col;
        k += 2;
      } else if ((c === 38 || c === 48) && codes[k + 1] === 2) {
        const col = `rgb(${codes[k + 2] ?? 0},${codes[k + 3] ?? 0},${codes[k + 4] ?? 0})`;
        if (c === 38) st.fg = col;
        else st.bg = col;
        k += 4;
      }
    }
  }
  flush(text.slice(last));
  void open;
  return out;
}
