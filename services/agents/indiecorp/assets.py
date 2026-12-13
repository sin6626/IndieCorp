"""PRD 10.1 的 7 类资产结构校验。

只校验键和类型（字符串非空、数字、非空列表），字数和条数是提示词要求、按 5.6 抽检，不在这里拒收。
pricing 的主推档月价由程序写入，等于本局当前的新用户单价；定价之前（D2~D6 的现金告急）没有单价，保留模型给的月价。
"""

import json
from typing import Any

NUMBER = 'number'

SCHEMAS: dict[str, dict[str, Any]] = {
    'positioning': {'positioning': str, 'targetUsers': str, 'differentiator': str},
    'launch_post': {'platform': str, 'body': str, 'hashtags': [str]},
    'pricing': {'tiers': [{'name': str, 'monthlyPrice': NUMBER, 'perks': [str]}], 'recommendedTier': str, 'rationale': str},
    'objection_reply': {'items': [{'objection': str, 'reply': str}]},
    'landing_hero': {'headline': str, 'subheadline': str, 'sellingPoints': [str], 'cta': str},
    'competitor_counter': {'competitor': str, 'differentiators': [str], 'slogan': str},
    'chat_note': {'question': str, 'answer': str},
}
#: 由 uAgent 生成的资产类型；chat_note 由网页从私聊答复直接收录。
GENERATED = tuple(asset_type for asset_type in SCHEMAS if asset_type != 'chat_note')


def _shape(value: Any, spec: Any) -> Any:
    """按结构说明取出合规的值，多余的键丢掉；不合规时抛 ValueError。"""
    if spec is str:
        if isinstance(value, str) and value.strip():
            return value.strip()
    elif spec == NUMBER:
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return value
    elif isinstance(spec, list):
        if isinstance(value, list) and value:
            return [_shape(item, spec[0]) for item in value]
    elif isinstance(value, dict):
        return {key: _shape(value.get(key), item) for key, item in spec.items()}
    raise ValueError(f'不符合结构：{spec!r}')


def _json_object(text: str) -> Any:
    """容忍模型在 JSON 外面包代码块或说明文字。"""
    try:
        return json.loads(text)
    except ValueError:
        start, end = text.find('{'), text.rfind('}')
        if start < 0 or end <= start:
            raise
        return json.loads(text[start : end + 1])


def parse_asset(asset_type: str, text: str, new_user_price: float | None = None) -> dict | None:
    """结构合规时返回规整后的资产，否则返回 None（调用方重试 1 次后标 structureIncomplete）。"""
    try:
        asset = _shape(_json_object(text), SCHEMAS[asset_type])
    except (ValueError, KeyError):
        return None
    if asset_type == 'pricing':
        recommended = next((tier for tier in asset['tiers'] if tier['name'] == asset['recommendedTier']), None)
        if recommended is None:
            return None
        if new_user_price is not None:
            recommended['monthlyPrice'] = new_user_price
    return asset
