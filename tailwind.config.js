/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: "#18181B",
        "on-primary": "#FFFFFF",
        secondary: "#F5F5F4",
        "on-secondary": "#111827",
        surface: "#F5EFE6",
        "on-surface": "#0F172A",
        "surface-container": "#FFFFFF",
        "on-surface-container": "#0F172A",
        "surface-variant": "#E7E0D6",
        "on-surface-variant": "#334155",
        "emerald-start": "#00B894",
        "emerald-end": "#009B7D",
        "emerald-deep": "#007A62",
        "on-emerald-deep": "#FFFFFF",
        charcoal: "#1E293B",
        ink: "#0F172A",
        "ink-muted": "#475569",
        coral: "#F97316",
        amber: "#F59E0B",
        sky: "#3B82F6",
        success: "#0B7C57",
        "success-text": "#047857",
        danger: "#C73939",
        "danger-text": "#B91C1C",
        "warning-text": "#B45309",
        outline: "#CBD5E1",
        "orb-purple": "#8B5CF6",
        "orb-indigo": "#6366F1",
        // Preserved legacy tokens for untouchable ProtectedRoute
        upstream: {
          primary: "#007F78",
          accent: "#00BEAA",
          bg: "#F5EFE6",
          surface: "#FFFFFF",
          warning: "#FFB018",
          ink: "#0F172A",
        },
      },
      borderRadius: {
        sm: "8px",
        DEFAULT: "14px",
        md: "16px",
        lg: "22px",
        xl: "32px",
        full: "9999px",
      },
      spacing: {
        "gutter-xs": "4px",
        "gutter-sm": "8px",
        "gutter-md": "16px",
        "gutter-lg": "24px",
        "gutter-xl": "32px",
        section: "32px",
        "page-margin": "24px",
      },
      fontFamily: {
        sans: ['"IBM Plex Sans Arabic"', "sans-serif"],
        display: ['"IBM Plex Sans Arabic"', "sans-serif"],
        headline: ['"IBM Plex Sans Arabic"', "sans-serif"],
        title: ['"IBM Plex Sans Arabic"', "sans-serif"],
        body: ['"IBM Plex Sans Arabic"', "sans-serif"],
        label: ['"IBM Plex Sans Arabic"', "sans-serif"],
      },
      fontSize: {
        "display-lg": [
          "36px",
          { lineHeight: "44px", letterSpacing: "-0.5px", fontWeight: "700" },
        ],
        "display-lg-mobile": [
          "28px",
          { lineHeight: "36px", letterSpacing: "-0.25px", fontWeight: "700" },
        ],
        "headline-lg": [
          "30px",
          { lineHeight: "38px", letterSpacing: "-0.25px", fontWeight: "700" },
        ],
        "headline-md": [
          "24px",
          { lineHeight: "32px", letterSpacing: "0px", fontWeight: "700" },
        ],
        "headline-sm": [
          "20px",
          { lineHeight: "28px", letterSpacing: "0px", fontWeight: "600" },
        ],
        "title-lg": [
          "18px",
          { lineHeight: "26px", letterSpacing: "0px", fontWeight: "600" },
        ],
        "title-md": [
          "16px",
          { lineHeight: "24px", letterSpacing: "0px", fontWeight: "600" },
        ],
        "body-lg": [
          "15px",
          { lineHeight: "24px", letterSpacing: "0px", fontWeight: "400" },
        ],
        "body-md": [
          "14px",
          { lineHeight: "22px", letterSpacing: "0px", fontWeight: "400" },
        ],
        "body-sm": [
          "13px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "400" },
        ],
        "label-lg": [
          "14px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "label-md": [
          "12px",
          { lineHeight: "18px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "label-sm": [
          "11px",
          { lineHeight: "16px", letterSpacing: "0px", fontWeight: "500" },
        ],
      },
      transitionDuration: {
        "state-change": "150ms",
        "surface-enter": "250ms",
        "surface-exit": "150ms",
      },
      transitionTimingFunction: {
        "state-change": "ease-out",
        "surface-enter": "cubic-bezier(0.2, 0, 0, 1)",
        "surface-exit": "cubic-bezier(0.3, 0, 1, 1)",
      },
    },
  },
  plugins: [],
};
