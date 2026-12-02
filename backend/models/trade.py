"""Trade ledger models. Mirrored by hand in frontend/src/lib/ledger.ts — keep in sync."""

import re
import uuid
from datetime import datetime, timezone
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

Side = Literal["long", "short"]
Status = Literal["open", "closed"]


class TradeIn(BaseModel):
    trade_date: str  # YYYY-MM-DD — entry date for open positions, close date for closed trades
    ticker: str = Field(min_length=1, max_length=12)
    side: Side = "long"
    status: Status = "closed"
    entry_price: float = Field(gt=0)
    exit_price: Optional[float] = Field(default=None, ge=0)  # required when closed
    current_price: Optional[float] = Field(default=None, ge=0)  # manual mark for open positions
    opened_date: Optional[str] = None  # entry date, kept when an open position is closed
    shares: float = Field(gt=0)
    fees: float = Field(default=0, ge=0)
    realized_override: Optional[float] = None  # None → realized = net P/L
    wash_sale_adjustment: float = Field(default=0, ge=0)  # disallowed loss added back
    setup_type: str = Field(default="", max_length=60)
    tags: list[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=5000)

    @model_validator(mode="after")
    def _status_fields(self):
        if self.status == "closed" and self.exit_price is None:
            raise ValueError("exit_price is required for a closed trade")
        if self.status == "open":
            self.exit_price = None
            self.realized_override = None
            self.wash_sale_adjustment = 0
        return self

    @field_validator("trade_date")
    @classmethod
    def _date(cls, v: str) -> str:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
            raise ValueError("trade_date must be YYYY-MM-DD")
        datetime.strptime(v, "%Y-%m-%d")
        return v

    @field_validator("ticker")
    @classmethod
    def _ticker(cls, v: str) -> str:
        return v.strip().upper()

    @field_validator("setup_type")
    @classmethod
    def _setup(cls, v: str) -> str:
        return v.strip()

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str]) -> list[str]:
        seen: list[str] = []
        for t in v:
            t = t.strip()
            if t and t not in seen:
                seen.append(t[:40])
        return seen[:20]


class Trade(TradeIn):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    gross_pl: float = 0
    net_pl: float = 0
    return_pct: float = 0
    realized_gain_loss: float = 0
    adjusted_realized: float = 0
    unrealized_pl: Optional[float] = None  # open positions with a current price
    unrealized_pct: Optional[float] = None
    market_value: Optional[float] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    has_screenshot: bool = False
    # computed per request, not stored
    wash_sale_flag: bool = False
    wash_sale_suggested: float = 0
    wash_sale_related: list[str] = Field(default_factory=list)  # dates of matching same-ticker trades


class Bucket(BaseModel):
    period: str  # "2026-11" or week start "2026-11-23"
    net_pl: float
    trades: int


class EquityPoint(BaseModel):
    date: str
    net_pl: float
    cumulative: float


class GroupPerf(BaseModel):
    name: str
    trades: int
    wins: int
    losses: int
    win_rate: float
    net_pl: float
    avg_pl: float


class LedgerStats(BaseModel):
    total_trades: int
    wins: int
    losses: int
    win_rate: float
    avg_winner: float
    avg_loser: float
    largest_gain: float
    largest_loss: float
    total_gross_pl: float
    total_fees: float
    total_net_pl: float
    total_realized: float
    total_wash_adjustment: float
    total_adjusted_realized: float
    profit_factor: Optional[float]
    week_net_pl: float  # current week (Mon–Sun) of today
    month_net_pl: float  # current calendar month of today
    today: str
    monthly: list[Bucket]
    weekly: list[Bucket]
    daily: list[Bucket]  # period = YYYY-MM-DD
    equity: list[EquityPoint]
    wash_sale_flags: int
    by_setup: list[GroupPerf]
    by_tag: list[GroupPerf]
    open_positions: int = 0
    open_priced: int = 0  # open positions that have a current price
    open_cost_basis: float = 0
    open_market_value: float = 0
    total_unrealized_pl: float = 0


class PriceUpdate(BaseModel):
    current_price: float = Field(ge=0)


class CloseRequest(BaseModel):
    shares: float = Field(gt=0)
    exit_price: float = Field(ge=0)
    close_date: str
    fees: float = Field(default=0, ge=0)  # closing commission

    @field_validator("close_date")
    @classmethod
    def _date(cls, v: str) -> str:
        datetime.strptime(v, "%Y-%m-%d")
        return v


class CloseResult(BaseModel):
    closed: "Trade"
    remaining: Optional["Trade"] = None


class LedgerMeta(BaseModel):
    setup_types: list[str]
    tags: list[str]
    tickers: list[str]


class ImportMapping(BaseModel):
    """Column names chosen by the user for an unrecognised CSV."""
    kind: Literal["fills", "trades"]
    date: str
    symbol: str
    side: Optional[str] = None
    qty: Optional[str] = None
    price: Optional[str] = None
    entry: Optional[str] = None
    exit: Optional[str] = None
    shares: Optional[str] = None
    fees: Optional[str] = None


class ImportPreviewTrade(TradeIn):
    duplicate: bool = False


class ImportPreview(BaseModel):
    format: str  # webull | schwab | thinkorswim | generic
    headers: list[str]
    needs_mapping: bool
    guess: Optional[ImportMapping] = None
    trades: list[ImportPreviewTrade]
    open_positions: list[str]
    skipped: int


class ImportCommit(BaseModel):
    trades: list[TradeIn] = Field(max_length=5000)


class ImportResult(BaseModel):
    inserted: int
    duplicates_skipped: int


class SheetSyncStatus(BaseModel):
    available: bool  # Google Sheets connection configured for this app
    is_owner: bool
    owner_email: Optional[str] = None  # only shown to the owner
    enabled: bool = False
    spreadsheet_url: Optional[str] = None
    last_synced_at: Optional[datetime] = None
    last_error: Optional[str] = None
    synced_rows: int = 0


class SheetOwnerUpdate(BaseModel):
    email: str = Field(min_length=3, max_length=200)


class RecapStatus(BaseModel):
    is_owner: bool
    available: bool  # Gmail connected
    enabled: bool = True
    to_email: Optional[str] = None
    schedule: str = "Weekdays at 8:00 PM Eastern"
    last_sent_at: Optional[datetime] = None
    last_result: Optional[str] = None


class RecapPreview(BaseModel):
    date: str
    subject: str
    html: str
    trades: int


class RecapSettingsUpdate(BaseModel):
    enabled: Optional[bool] = None
    to_email: Optional[str] = Field(default=None, max_length=200)
