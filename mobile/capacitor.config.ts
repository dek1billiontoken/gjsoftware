import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "th.gjsoftware.hospitalpharmacy",
  appName: "GJSoftware Mobile",
  webDir: "dist",
  server: {
    androidScheme: "https",
    cleartext: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: "#0f172a",
    },
  },
};

export default config;
