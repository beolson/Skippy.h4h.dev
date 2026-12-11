import { describeMessageAccess } from "@h4hkit/skippy-message-access-contract/testing";
import { MessageAccessMemory } from "./message-access-memory";

describeMessageAccess("memory", MessageAccessMemory);
