import { contractCommand } from "../../src/shared/api";
import type {
  ApiCommandContract,
  CommandOutcome,
} from "../../src/shared/api-contract";

const contract = {} as ApiCommandContract<
  { version: number; enabled?: boolean },
  { id: string; version: number }
>;
async function checkContract() {
  const result = await contractCommand(contract, {
    version: 0,
    enabled: false,
  });
  result.version satisfies number;
  // @ts-expect-error No unknown response field may be inferred as any.
  result.missing;
  // @ts-expect-error A different version type must fail the request contract.
  await contractCommand(contract, { version: "1" });
  // @ts-expect-error Unknown fields cannot silently enter this command.
  await contractCommand(contract, { version: 1, missing: true });
  // @ts-expect-error Confirmed is not a failed-command outcome.
  const invalid: CommandOutcome = "confirmed";
  return invalid;
}
void checkContract;
