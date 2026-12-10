let activeStylesheet: HTMLLinkElement | null = null;

export type ThemeName = "hazbot" | "codap" | "datagoat";

async function themeUrl(name: ThemeName): Promise<string> {
  if (name === "hazbot")
    return (await import("../src/styles/hazbot.css?url")).default;
  if (name === "datagoat")
    return (await import("../src/styles/datagoat.css?url")).default;
  return (await import("../src/styles/codap.css?url")).default;
}

export async function loadTheme(name: ThemeName) {
  if (activeStylesheet) activeStylesheet.remove();
  const url = await themeUrl(name);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = url;
  document.head.appendChild(link);
  activeStylesheet = link;
}
