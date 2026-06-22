/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "#FAF8F5",
        foreground: "#1F2937",
        card: "#FFFFFF",
        "card-foreground": "#1F2937",
        border: "#E7E2DB",
        primary: "#4F7A6A",
        "primary-foreground": "#FFFFFF",
        muted: "#F5F2EE",
        "muted-foreground": "#6B7280",
        accent: "#4F7A6A",
        "accent-foreground": "#FFFFFF",
        success: "#2F855A",
        warning: "#D97706",
        danger: "#DC2626",
        info: "#4B5563",
      },
      fontFamily: {
        sans: ['Inter', 'Manrope', 'sans-serif'],
      },
      borderRadius: {
        lg: `var(--radius)`,
        md: `calc(var(--radius) - 2px)`,
        sm: `calc(var(--radius) - 4px)`,
      },
    },
  },
  plugins: [],
}
