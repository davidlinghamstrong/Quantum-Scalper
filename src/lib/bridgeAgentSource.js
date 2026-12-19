// The Python bridge agent the user runs on the Windows PC where MT5 is open.
// Kept as source text so the Broker page can offer it as a download.
// Bump AGENT_VERSION together with AGENT_VERSION inside the script below.
export const AGENT_VERSION = 2;

export const BRIDGE_AGENT_SOURCE = `"""
Quantum Scalper - local MT5 bridge agent (free, runs on your own Windows PC).

It connects to the MetaTrader 5 terminal that is open and logged in on this
machine, polls the Quantum Scalper app for commands, executes them through the
official MetaTrader5 Python package and sends the results back.

Setup (once):
    pip install MetaTrader5 requests

Run:
    python bridge_agent.py --url https://your-app-url --token YOUR_BRIDGE_TOKEN

Keep the MT5 terminal open and logged in while the engine is trading.
Press Ctrl+C to stop.
"""
import argparse
import datetime
import time

import requests
import MetaTrader5 as mt5

TIMEFRAMES = {"M1": mt5.TIMEFRAME_M1, "M5": mt5.TIMEFRAME_M5, "M15": mt5.TIMEFRAME_M15}
MAGIC = 4404
AGENT_VERSION = 2


def resolve_symbol(name):
    name = str(name or "").upper()
    if not name:
        raise RuntimeError("No symbol was given.")
    if mt5.symbol_info(name) is not None:
        mt5.symbol_select(name, True)
        return name
    for info in mt5.symbols_get() or []:
        if info.name.upper().startswith(name):
            mt5.symbol_select(info.name, True)
            return info.name
    raise RuntimeError("Symbol %s is not available on this MT5 account." % name)


def filling_mode(symbol):
    info = mt5.symbol_info(symbol)
    if info is not None:
        if info.filling_mode & 2:
            return mt5.ORDER_FILLING_IOC
        if info.filling_mode & 1:
            return mt5.ORDER_FILLING_FOK
    return mt5.ORDER_FILLING_RETURN


def handle(command):
    kind = command.get("type")
    payload = command.get("payload") or {}

    if kind == "account_info":
        account = mt5.account_info()
        if account is None:
            raise RuntimeError("MT5 is not logged in: %s" % str(mt5.last_error()))
        data = account._asdict()
        return {
            "balance": data.get("balance"),
            "equity": data.get("equity"),
            "currency": data.get("currency"),
            "leverage": data.get("leverage"),
            "login": str(data.get("login")),
            "server": data.get("server"),
            "name": data.get("name"),
            "is_demo": data.get("trade_mode") == getattr(mt5, "ACCOUNT_TRADE_MODE_DEMO", 0),
        }

    if kind == "candles":
        symbol = resolve_symbol(payload.get("symbol"))
        timeframe = TIMEFRAMES.get(payload.get("timeframe") or "M1", mt5.TIMEFRAME_M1)
        bars = int(payload.get("bars") or 300)
        rates = mt5.copy_rates_from_pos(symbol, timeframe, 0, bars)
        if rates is None:
            raise RuntimeError("No candles for %s: %s" % (symbol, str(mt5.last_error())))
        return {
            "candles": [
                {
                    "time": int(r["time"]) * 1000,
                    "open": float(r["open"]),
                    "high": float(r["high"]),
                    "low": float(r["low"]),
                    "close": float(r["close"]),
                    "tickVolume": int(r["tick_volume"]),
                    "spread": int(r["spread"]),
                }
                for r in rates
            ]
        }

    if kind == "price":
        symbol = resolve_symbol(payload.get("symbol"))
        tick = mt5.symbol_info_tick(symbol)
        if tick is None:
            raise RuntimeError("No price for %s: %s" % (symbol, str(mt5.last_error())))
        return {"bid": float(tick.bid), "ask": float(tick.ask)}

    if kind == "place_order":
        symbol = resolve_symbol(payload.get("symbol"))
        info = mt5.symbol_info(symbol)
        tick = mt5.symbol_info_tick(symbol)
        if tick is None:
            raise RuntimeError("No price for %s: %s" % (symbol, str(mt5.last_error())))
        direction = payload.get("direction")
        long = direction == "long"
        digits = int(info.digits) if info is not None else 5
        point = float(info.point) if info is not None else 0.00001
        spread_points = float(getattr(info, "spread", 0) or 0)
        stops_points = float(getattr(info, "trade_stops_level", 0) or 0)
        # Brokers reject a stop or target inside their minimum stop distance
        # (error 10016). Keep a cushion over that limit and over the spread.
        min_dist = max(stops_points + 2.0, spread_points + 3.0, 12.0) * point
        bid = float(tick.bid)
        ask = float(tick.ask)
        price = ask if long else bid
        sl = float(payload.get("stopLoss") or 0)
        tp = float(payload.get("takeProfit") or 0)
        if long:
            if sl > 0 and sl > bid - min_dist:
                sl = bid - min_dist
            if tp > 0 and tp < ask + min_dist:
                tp = ask + min_dist
        else:
            if sl > 0 and sl < ask + min_dist:
                sl = ask + min_dist
            if tp > 0 and tp > bid - min_dist:
                tp = bid - min_dist
        sl = round(sl, digits) if sl > 0 else 0.0
        tp = round(tp, digits) if tp > 0 else 0.0
        request = {
            "action": mt5.TRADE_ACTION_DEAL,
            "symbol": symbol,
            "volume": float(payload.get("lots")),
            "type": mt5.ORDER_TYPE_BUY if long else mt5.ORDER_TYPE_SELL,
            "price": price,
            "sl": sl,
            "tp": tp,
            "deviation": int(max(20, round(min_dist / point))),
            "magic": MAGIC,
            "comment": str(payload.get("comment") or "quantum-scalper")[:31],
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": filling_mode(symbol),
        }
        result = mt5.order_send(request)
        if result is None:
            raise RuntimeError("MT5 did not answer the order: %s" % str(mt5.last_error()))
        if result.retcode not in (mt5.TRADE_RETCODE_DONE, mt5.TRADE_RETCODE_PLACED):
            raise RuntimeError("Order rejected: %s (code %s)" % (result.comment, result.retcode))
        order_ticket = str(result.order)
        position_id = order_ticket
        positions = mt5.positions_get(symbol=symbol) or []
        match = [p for p in positions if str(p.ticket) == order_ticket]
        if match:
            position_id = str(match[0].ticket)
        elif positions:
            now_ts = time.time()
            recent = [p for p in positions if now_ts - p.time <= 30]
            if recent:
                newest = max(recent, key=lambda p: (p.time, p.ticket))
                position_id = str(newest.ticket)
        return {
            "positionId": position_id,
            "orderId": order_ticket,
            "price": float(result.price),
            "stopLoss": sl,
            "takeProfit": tp,
        }

    if kind == "close_position":
        ticket = int(payload.get("positionId"))
        positions = mt5.positions_get(ticket=ticket)
        if not positions:
            return {"closed": True, "note": "the position was already closed"}
        position = positions[0]
        tick = mt5.symbol_info_tick(position.symbol)
        if tick is None:
            raise RuntimeError("No price for %s: %s" % (position.symbol, str(mt5.last_error())))
        closing_buy = position.type == mt5.POSITION_TYPE_BUY
        request = {
            "action": mt5.TRADE_ACTION_DEAL,
            "position": ticket,
            "symbol": position.symbol,
            "volume": float(position.volume),
            "type": mt5.ORDER_TYPE_SELL if closing_buy else mt5.ORDER_TYPE_BUY,
            "price": float(tick.bid if closing_buy else tick.ask),
            "deviation": 20,
            "magic": MAGIC,
            "comment": "quantum-scalper-close",
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": filling_mode(position.symbol),
        }
        result = mt5.order_send(request)
        if result is None:
            raise RuntimeError("MT5 did not answer the close: %s" % str(mt5.last_error()))
        if result.retcode not in (mt5.TRADE_RETCODE_DONE, mt5.TRADE_RETCODE_PLACED):
            raise RuntimeError("Close rejected: %s (code %s)" % (result.comment, result.retcode))
        return {"closed": True}

    if kind == "positions":
        open_positions = []
        for p in mt5.positions_get() or []:
            open_positions.append({
                "id": str(p.ticket),
                "symbol": p.symbol,
                "direction": "long" if p.type == mt5.POSITION_TYPE_BUY else "short",
                "lots": float(p.volume),
                "entry": float(p.price_open),
                "price": float(p.price_current),
                "sl": float(p.sl),
                "tp": float(p.tp),
                "profit": float(p.profit),
                "time": int(p.time) * 1000,
            })
        closed = {}
        try:
            now = datetime.datetime.now()
            deals = mt5.history_deals_get(
                now - datetime.timedelta(hours=2),
                now + datetime.timedelta(minutes=2),
            ) or []
            for d in deals:
                if d.entry != mt5.DEAL_ENTRY_OUT:
                    continue
                pid = str(d.position_id)
                item = closed.setdefault(pid, {"id": pid, "price": 0.0, "profit": 0.0, "time": 0})
                item["profit"] += float(d.profit) + float(d.commission) + float(d.swap)
                if int(d.time) * 1000 >= item["time"]:
                    item["time"] = int(d.time) * 1000
                    item["price"] = float(d.price)
        except Exception:
            pass
        return {"positions": open_positions, "closed": list(closed.values())}

    raise RuntimeError("Unknown command: %s" % str(kind))


def main():
    parser = argparse.ArgumentParser(description="Quantum Scalper local MT5 bridge agent")
    parser.add_argument("--url", required=True, help="Your Quantum Scalper app URL")
    parser.add_argument("--token", required=True, help="Bridge token from the Broker page")
    parser.add_argument("--terminal", default=None, help="Optional path to terminal64.exe")
    parser.add_argument("--login", default=None, help="Optional MT5 login")
    parser.add_argument("--password", default=None, help="Optional MT5 password")
    parser.add_argument("--server", default=None, help="Optional MT5 server name")
    args = parser.parse_args()

    endpoint = args.url.rstrip("/") + "/api/public-routes/bridge"
    headers = {"x-bridge-token": args.token, "Content-Type": "application/json"}

    init_args = {}
    if args.terminal:
        init_args["path"] = args.terminal
    if args.login:
        init_args["login"] = int(args.login)
    if args.password:
        init_args["password"] = args.password
    if args.server:
        init_args["server"] = args.server

    if not mt5.initialize(**init_args):
        print("Could not connect to MetaTrader 5:", mt5.last_error())
        print("Open the MT5 terminal, log in to your account and keep it running, then start the agent again.")
        return

    info = mt5.account_info()
    if info is not None:
        print("Connected to MT5 account %s on %s" % (info.login, info.server))
    else:
        print("Connected to MT5, but no account is logged in yet.")
    print("Polling", endpoint, "- keep this window open. Press Ctrl+C to stop.")

    pending_results = []
    last_heartbeat = 0
    try:
        while True:
            body = {}
            if pending_results:
                body["results"] = pending_results
                pending_results = []
            if time.time() - last_heartbeat >= 5:
                try:
                    account = handle({"type": "account_info"})
                    account["agent_version"] = AGENT_VERSION
                    body["account"] = account
                    last_heartbeat = time.time()
                except Exception as error:
                    print("Account check failed:", error)

            try:
                response = requests.post(endpoint, json=body, headers=headers, timeout=25)
            except Exception as error:
                print("Network error:", error)
                time.sleep(3)
                continue

            if response.status_code == 401:
                print("The app rejected the bridge token. Generate a new token on the Broker page and restart the agent.")
                time.sleep(10)
                continue
            if response.status_code >= 400:
                print("The app answered", response.status_code, response.text[:200])
                time.sleep(3)
                continue

            commands = response.json().get("commands", [])
            for command in commands:
                try:
                    result = handle(command)
                    pending_results.append({"id": command["id"], "ok": True, "result": result})
                    print("done:", command.get("type"))
                except Exception as error:
                    pending_results.append({"id": command["id"], "ok": False, "error": str(error)})
                    print("failed:", command.get("type"), "-", error)

            if not commands and not pending_results:
                time.sleep(0.7)
    except KeyboardInterrupt:
        print("Stopping the bridge agent.")
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
`;
