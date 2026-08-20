import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#f6f8fb",
        line: "rgba(148, 163, 184, 0.2)",
        baseBlue: "#0052ff",
        mint: "#23c483",
        night: "#070a12",
        panel: "#0f172a",
        panelSoft: "#111c2f"
      }
    }
  },
  plugins: []
};

export default config;
