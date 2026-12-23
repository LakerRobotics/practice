// Runs before Synthesis: turns on the Laker changes and sensible first-run settings. Nothing here talks to the network.
if (!new URLSearchParams(location.search).has("laker")) history.replaceState(null, "", "?laker=lab,all,passes8" + location.hash)
try {
    const p = JSON.parse(localStorage.getItem("Preferences") ?? "{}")
    p.User = { ...p.User, HasSeenOnboardingTour: true, ShowViewCube: false, RenderProtectedZones: false, ReportAnalytics: false, TouchControls: false }
    p.Quality ??= { shadowMapSize: 1024, antiAliasing: false }
    localStorage.setItem("Preferences", JSON.stringify(p))
} catch { /* private browsing: defaults are fine */ }
window.lakerPractice = true
