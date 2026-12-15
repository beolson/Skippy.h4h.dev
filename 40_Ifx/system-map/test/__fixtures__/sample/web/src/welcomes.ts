import { DeliveryJob } from "@sample/delivery-manager-contract";
import { DatabaseUtilityPostgres } from "@sample/database-utility-postgres";
import { FormattingEngineLive } from "@sample/formatting-engine";
import { IdUtilityNanoid } from "@sample/id-utility";
import { MessageAccessPostgres } from "@sample/message-access-postgres";
import { PunctuationEngineLive } from "@sample/punctuation-engine";
import { Client, Job } from "@h4hkit/service-ifx";
import { WelcomeManagerGreetings, WelcomeManagerHistory } from "@sample/welcome-manager-contract";
import { WelcomeManagerGreetingsLive, WelcomeManagerHistoryLive } from "@sample/welcome-manager";
import { Effect, Layer } from "effect";

/** The implementations this app chooses for each contract the managers need. */
const Implementations = Layer.mergeAll(
  FormattingEngineLive,
  PunctuationEngineLive,
  IdUtilityNanoid,
  MessageAccessPostgres,
  Job.client(DeliveryJob).pipe(Layer.provide(Job.queueMemory)),
);

const client = Client.runtime(
  Layer.mergeAll(WelcomeManagerGreetingsLive, WelcomeManagerHistoryLive).pipe(
    Layer.provide(Implementations),
    Layer.provide(DatabaseUtilityPostgres),
  ),
);

export const getHome = () =>
  client.run(
    Effect.all({
      greeting: WelcomeManagerGreetings.use((greetings) => greetings.greet("world")),
      recent: WelcomeManagerHistory.use((history) => history.recent()),
    }),
  );

export const welcomeLater = (name: string) =>
  client.run(WelcomeManagerGreetings.use((greetings) => greetings.welcomeLater(name)));
