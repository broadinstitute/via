import colors from "../libs/colors";

/** The age groups' colours, light to dark by age; the API sends the groups without any. */
const AGE_COLOR: Record<string, string> = {
  "18–29": "#B8DCEF",
  "30–39": "#8DC6E5",
  "40–49": "#5FAEDA",
  "50–59": "#3B8FC4",
  "60–69": "#2569A0",
  "70+": "#17456F",
};

export function ageColor(label: string): string {
  return AGE_COLOR[label] ?? colors.subpopOther;
}
