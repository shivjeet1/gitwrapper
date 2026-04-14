(() => {
  const key = "gitwrap:theme";
  let theme = null;

  try {
    theme = window.localStorage.getItem(key);
  } catch {
    /* storage can be unavailable */
  }

  if (theme !== "light" && theme !== "dark") {
    theme =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  document.documentElement.dataset.theme = theme;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#000000" : "#f2f2ed");
})();
