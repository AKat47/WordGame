import { render } from "@testing-library/react";
import { ThemeProvider } from "../src/context/ThemeContext";

export function renderWithTheme(ui) {
  return render(<ThemeProvider>{ui}</ThemeProvider>);
}
