#!/usr/bin/env python3
"""Move legacy item modification times to their parent todo entries."""
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from memory.storage import ApiError, Repository


def parsed(value):
    stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)


def migrate(repository):
    changed = 0
    ids = repository.entries.distinct('_id', {'entry_type': 'todo', 'items.updated_at': {'$exists': True}})
    for entry_id in ids:
        while True:
            doc = repository.get(entry_id)
            item_times = [item['updated_at'] for item in doc['items'] if item.get('updated_at')]
            if not any('updated_at' in item for item in doc['items']):
                break
            latest = max([doc['updated_at'], *item_times], key=parsed)
            for item in doc['items']:
                item.pop('updated_at', None)
            doc['updated_at'] = latest
            try:
                repository.replace(doc)
                changed += 1
                break
            except ApiError as error:
                if error.status != 409:
                    raise
    return changed


if __name__ == '__main__':
    repo = Repository()
    try:
        print(f'Migrated {migrate(repo)} todo entries')
    finally:
        repo.client.close()
