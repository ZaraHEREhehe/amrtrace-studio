// collapsible sidebar: icons only when collapsed, and the choice is remembered
const KEY = "amrtrace.sidebar.collapsed";
const shell = document.querySelector(".app-shell");
const toggles = document.querySelectorAll(".sidebar-toggle");

function remembered() {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function remember(collapsed) {
  try {
    window.localStorage.setItem(KEY, collapsed ? "1" : "0");
  } catch {
    // the sidebar still works without saving the choice
  }
}

function apply(collapsed) {
  shell.classList.toggle("sidebar-collapsed", collapsed);

  for (const toggle of toggles) {
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
    toggle.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
  }
}

if (shell && toggles.length) {
  // each item shows its name as a tooltip when only the icon is visible
  for (const item of document.querySelectorAll(".nav-button")) {
    const label = item.querySelector(".nav-label");

    if (label) {
      item.title = label.textContent.trim();
    }
  }

  // phones get a menu button instead, and middling windows start with icons only so the page keeps its room
  const phone = window.matchMedia("(max-width: 760px)");
  const middling = window.matchMedia("(min-width: 761px) and (max-width: 1000px)");
  const menu = document.querySelector(".menu-toggle");

  function setMenu(open) {
    shell.classList.toggle("menu-open", open);
    menu?.setAttribute("aria-expanded", String(open));
  }

  function fit() {
    setMenu(false);
    apply(phone.matches ? false : middling.matches ? true : remembered());
  }

  fit();
  phone.addEventListener("change", fit);
  middling.addEventListener("change", fit);

  menu?.addEventListener("click", () => setMenu(!shell.classList.contains("menu-open")));

  // choosing a page closes the phone menu
  for (const item of document.querySelectorAll(".nav-button")) {
    item.addEventListener("click", () => setMenu(false));
  }

  for (const toggle of toggles) {
    toggle.addEventListener("click", () => {
      const collapsed = !shell.classList.contains("sidebar-collapsed");
      apply(collapsed);

      // only a wide window remembers the choice
      if (!middling.matches) remember(collapsed);
    });
  }
}
