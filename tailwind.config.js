/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans Arabic"', "sans-serif"],
      },
      colors: {
        upstream: {
          primary: "#007F78",
          accent: "#00BEAA",
          bg: "#F4F4F4",
          surface: "#FFFFFF",
          warning: "#FFB018",
          ink: "#203233",
        },
      },
    },
  },
  plugins: [],
};
