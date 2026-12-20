<?php

declare(strict_types=1);

namespace Pageloom;

/** The request never got an answer: network failure or timeout, after the retries. */
final class PageloomConnectionError extends \RuntimeException
{
}
