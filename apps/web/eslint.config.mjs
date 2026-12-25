import next from "eslint-config-next/core-web-vitals";

const config = [
  { ignores: [".next/**", "next-env.d.ts"] },
  ...next,
  { rules: {
    // Media URLs are short-lived signed links straight from storage, so the image optimiser can't cache them.
    "@next/next/no-img-element": "off",
    // Copy is full of apostrophes; they are safe in JSX text.
    "react/no-unescaped-entities": "off",
  } },
];
export default config;
