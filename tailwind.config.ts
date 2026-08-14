import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#101418",
        line: "#d9e2e8",
        baseBlue: "#0052ff",
        mint: "#23c483"
      }
    }
  },
  plugins: []
};

export default config;
