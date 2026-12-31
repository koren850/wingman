// A reply that hits the output limit: the extra line it stopped in is left out, everything before it stays.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutCutLine } from "./moments/run.ts";
import { guardDid } from "./guards.ts";

test("an extra line that the output limit cut off is left out; a cut line to say is not touched here", () => {
  const head = "ANS\nVALUE: 3\nAIM: me\nSAY: We renew it.";
  assert.equal(withoutCutLine(`${head}\nMORE:\n- Every note\n- After the renewal w`), `${head}\nMORE:\n- Every note`);
  assert.equal(withoutCutLine(`${head}\nMORE: After the renewal w`), head);
  assert.equal(withoutCutLine(`${head}\nWHY: because the cer`), head);
  assert.equal(withoutCutLine("ANS\nVALUE: 3\nSAY: We ren"), "ANS\nVALUE: 3\nSAY: We ren");
});

test("guardDid: only a deed that the user told; a plan or a denial is no deed", () => {
  for (const line of ["I checked: the certificate expired.", "We've just fixed it.", "בדקתי: תעודת האבטחה פגה, נחדש אותה עכשיו"]) {
    assert.equal(guardDid(line, "The certificate renews every year.").ok, false, line);
  }
  assert.ok(guardDid("בדקתי, התעודה פגה.", "אתמול בדקתי את התעודה").ok);
  assert.ok(guardDid("We checked it.", "I have already checked the server").ok);
  for (const line of ["I will check and come back.", "Once we've checked, we call you.", "עוד לא בדקתי", "אחרי שבדקנו נחזור", "נבדוק את התעודה"])
    assert.ok(guardDid(line, "").ok, line);
});
