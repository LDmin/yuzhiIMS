import { IsIn } from "class-validator";

export class SetListingDto {
  /** active 上架，discontinued 下架。 */
  @IsIn(["active", "discontinued"])
  status!: "active" | "discontinued";
}
