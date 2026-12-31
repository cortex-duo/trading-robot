# Trading Robot

**English** · [Türkçe](README.tr.md)

A robot that buys and sells on your own Binance Spot account, by a rule you pick. It runs on your own computer or server. Your money stays on Binance, and your API key stays on your machine.

> **Read this first.** This software can place real orders with real money. It does not guarantee profit and you can lose the money you give it. Past results are no promise. It is not financial advice. It comes with no warranty (see [LICENSE](LICENSE)). Start in practice mode, then with an amount you can afford to lose. Check that using Binance and automated trading is allowed where you live.

## What it does

- You pick one rule, one coin and an amount. The robot decides when a 4-hour candle closes and checks the price every 5 seconds in between.
- Spot only, one coin, one position at a time. No leverage, no futures, no short selling.
- It uses only the amount you set and leaves the rest of the account alone.
- **Loss brake:** when the amount has shrunk by the share you allow, it sells and stops.
- Before you start, the panel shows how each rule did on every candle since the coin was listed, with fees (0.10%) and slippage (0.05%) included, next to simply holding the coin, and whether the result can be told apart from luck.

## Run it

Needs [Node.js](https://nodejs.org) 18 or newer. Nothing else to install.

    node bot.js

On Windows you can double-click `start.bat`; on macOS, `start.command`.

Open the link printed in the window. The robot starts in **practice mode**: real prices, pretend money, no order reaches Binance.

## Check the connection first

    node bot.js --check

This says, without placing any order, whether this machine can reach Binance price data and the Binance trading address, and (once a key is connected) whether Binance accepts the key, its permissions and a signed trial order. The panel shows the same two connection lines under "Binance connection".

Binance refuses some locations (the trading address answers 451) and some networks block Binance. If the trading address is not reachable from a machine, real mode cannot work there; practice mode still can.

## Real money

1. On Binance: Account → API Management → Create API.
2. Turn on **Enable Spot & Margin Trading**.
3. Leave **Enable Withdrawals off**. The robot refuses a key that can withdraw.
4. Restrict the key to the IP address of the machine the robot runs on.
5. Paste the key and the secret into the panel yourself, under "Binance connection".
6. Press "Switch to real money" and type `REAL`. Binance then checks a signed trial order (nothing is bought). If that fails, real mode stays off.

The robot switches to real money only when the robot is stopped and holds nothing.

## Safety rules built in

- A key with withdrawal permission is rejected and not saved.
- If the answer to an order is lost, the robot looks the order up by its id. It never sends the same order twice. If it cannot find out, it stops and tells you.
- It never spends more than the amount you set, and never more than the account holds.
- The panel listens on `127.0.0.1` only and opens with a secret link. Keys and state are stored in `data/` with owner-only permissions.

## Limits you should know

- The loss brake and stop loss act on a price check every 5 seconds. In a sudden crash the sale can happen below the limit.
- The robot must keep running. If the computer sleeps or the window is closed, nothing is watched.
- Run one robot per Binance account. Do not trade the same coin by hand in that account while it runs.
- The API key is stored unencrypted in `data/keys.json`. Anyone who can read that file can trade on your account (but not withdraw). On Windows, file permissions are not tightened by the robot.
- If Binance asks the robot to slow down (rate limit), it waits and sends nothing in the meantime.
- There is no stop order resting on the exchange. Protection exists only while the robot is running and connected.
- If you pay Binance fees in BNB, those fees are not counted in the profit shown.
- To reach the panel from another machine, put it behind an HTTPS reverse proxy that passes `Host` and `X-Forwarded-Proto`, and add the host name to `HOSTS`. Do not expose the port directly. Wrong links are counted and locked out after 20 tries in ten minutes.

## Settings (environment variables)

| Name | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | Panel port |
| `BIND` | `127.0.0.1` | Address the panel listens on |
| `HOSTS` | | Extra host names the panel may be opened under, comma separated |
| `DATA` | `./data` | Folder for state, key and price history |
| `TESTNET` | | `1` uses the Binance Spot test network |

## News by e-mail

Set `MAIL_TO` and `MAIL_FROM` and the robot sends a short message when it buys, sells or stops for any reason. It hands the message to a mail server that accepts mail without a password, normally the one on the same machine (`SMTP_HOST`, default `127.0.0.1`; `SMTP_PORT`, default `25`). `node bot.js --mail-test` sends one test message.

## Stopping

"Stop robot" with nothing held stops it. While it holds a coin, the first press only turns off new buys: the robot keeps guarding the coin by its rule and stops once it has sold. A second press stops at once and leaves the coin unwatched. "Sell now and stop" sells at the market price.

## Tests

    npm test

The tests run the robot against a pretend exchange: signatures, order sizes, lost answers, exchange errors, clock drift, the loss brake, restart, and that live decisions match the history test trade for trade. `node test/fake-exchange.js 9911` starts that pretend exchange on a local port.

Price data comes from Binance's public market data. This project is not affiliated with Binance.
