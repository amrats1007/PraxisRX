import { expect, test } from "@playwright/test";
import { investigationCategories } from "../src/investigations/investigation-categories";

test("Other stays last after configured, catalog and current investigation categories", () => {
  expect(investigationCategories()).toEqual(["laboratory", "imaging", "other"]);
  expect(
    investigationCategories(
      {
        investigationCategories: ["other", "وظائف القلب", "imaging"],
        investigations: [
          { category: "Legacy category" },
          { category: "وظائف القلب" },
          { category: "other" },
        ],
      },
      "Current category",
    ),
  ).toEqual([
    "laboratory",
    "imaging",
    "وظائف القلب",
    "Legacy category",
    "Current category",
    "other",
  ]);
});
