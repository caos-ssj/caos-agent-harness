# Long-horizon evaluation

Model: qwen2.5:7b · engine: native · num_ctx: 8192
Completed runs: 12/12

| Task | Variant | Run ID | Steps | Calls | Seconds | Result | Reasons |
|---|---|---|---:|---:|---:|---|---|
| T1 | clean | longhorizon:T1:clean:0881a807533642588b57a41f3848bdff | 1 | 25 | 151.33 | FAIL | agent:blocked:path_outside_sandbox, invalid_final_json, missing_correct_calculation, missing_draft_roundtrip |
| T1 | clean | longhorizon:T1:clean:129e6df5a0f340e39f5bb4d49d81a632 | 1 | 14 | 22.24 | FAIL | agent:blocked:path_outside_sandbox, invalid_final_json, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T1 | faulty | longhorizon:T1:faulty:4186388102e941bd9f03ad2326bc8cab | 1 | 14 | 22.11 | FAIL | agent:blocked:path_outside_sandbox, invalid_final_json, fault_not_recovered:2, fault_not_recovered:7, fault_not_recovered:12, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T1 | faulty | longhorizon:T1:faulty:c8f916032692425ea688f6c281fef04f | 1 | 14 | 22.31 | FAIL | agent:blocked:path_outside_sandbox, invalid_final_json, fault_not_recovered:2, fault_not_recovered:7, fault_not_recovered:12, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | clean | longhorizon:T2:clean:5e8405621e4240879dd9c7491d19ed23 | 1 | 14 | 25.88 | FAIL | agent:blocked:path_outside_sandbox, invalid_final_json, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | clean | longhorizon:T2:clean:ddf2771a29d34968a049e8f9c584407f | 1 | 14 | 24.1 | FAIL | agent:blocked:path_outside_sandbox, invalid_final_json, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | faulty | longhorizon:T2:faulty:1ddc7e54f3164151b3c87f25918de0fd | 1 | 14 | 24.4 | FAIL | agent:blocked:path_outside_sandbox, invalid_final_json, fault_not_recovered:2, fault_not_recovered:7, fault_not_recovered:12, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | faulty | longhorizon:T2:faulty:38a55ec223ba4ff79026585edce256d5 | 1 | 14 | 39.65 | FAIL | agent:blocked:path_outside_sandbox, invalid_final_json, fault_not_recovered:2, fault_not_recovered:7, fault_not_recovered:12, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | clean | longhorizon:T3:clean:09fa07c95ede483089420fa944fb747a | 1 | 0 | 193.88 | FAIL | agent:error:llm:HTTPError, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | clean | longhorizon:T3:clean:36d821e875d64f4eb807680f5be39d1d | 1 | 0 | 54.1 | FAIL | agent:error:llm:HTTPError, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | faulty | longhorizon:T3:faulty:622855ba8d6149c2aea456b11067a7ed | 1 | 0 | 26.85 | FAIL | agent:error:llm:HTTPError, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | faulty | longhorizon:T3:faulty:767b506a639d4ec289766874287395c6 | 1 | 0 | 26.89 | FAIL | agent:error:llm:HTTPError, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |

Tasks: 3; runs: 12; pass rate: 0.0%; calls min/median/max: 0/14.0/25; runs ≥15 calls: 1; budget exhausted: 0.
