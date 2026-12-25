"""Large files in parts, as in packages/domain/src/mobile.ts (the same numbers: the phone app cuts the file by them)."""
PART_BYTES = 5 * 1024 * 1024  # the smallest part S3-compatible storage accepts, except for the last one
RESUMABLE_MAX_BYTES = 200 * 1024 * 1024
THUMBNAIL_MAX_BYTES = 256 * 1024


def part_count(size: int) -> int:
    return max(1, -(-size // PART_BYTES))


def part_size(size: int, number: int) -> int | None:
    """Size of one part (from 1), or None when the file has no such part."""
    count = part_count(size)
    if not 1 <= number <= count:
        return None
    return PART_BYTES if number < count else size - PART_BYTES * (count - 1)


def missing_parts(size: int, have: dict[int, int]) -> list[int]:
    """The parts still to be sent, given the size of each one that storage has."""
    return [n for n in range(1, part_count(size) + 1) if have.get(n) != part_size(size, n)]
