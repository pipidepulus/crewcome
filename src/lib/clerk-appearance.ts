import type { Appearance } from "@clerk/ui";

export const clerkAppearance: Appearance = {
  options: {
    unsafe_disableDevelopmentModeWarnings: true,
  },
  elements: {
    footerItem: {
      display: "none",
    },
  },
};
