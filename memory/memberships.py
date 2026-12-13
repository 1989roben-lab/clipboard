"""Independent membership cards with calendar-date expiration."""
import re
from datetime import date

from .entries import require
from .storage import ApiError


def save(repo, payload, card_id=None):
    name = payload.get('name')
    expires = payload.get('expires')
    require(isinstance(name, str) and 0 < len(name.strip()) <= 100, '会员卡名字需要 1 至 100 个字符')
    require(isinstance(expires, str) and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', expires), '请选择到期日期')
    try:
        date.fromisoformat(expires)
    except ValueError:
        raise ApiError(400, '到期日期无效') from None

    card = {'name': name.strip(), 'expires': expires}
    if card_id is None:
        card['id'] = repo.next_id('memberships')
        repo.db.memberships.insert_one({'_id': card['id'], **card})
    else:
        card['id'] = card_id
        result = repo.db.memberships.update_one({'_id': card_id}, {'$set': card})
        require(result.matched_count, '会员卡不存在', 404)
    return card
