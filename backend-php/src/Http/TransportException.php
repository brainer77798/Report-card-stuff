<?php

declare(strict_types=1);

namespace GradePilot\Backend\Http;

/** The request never got a usable answer (DNS, TLS, timeout, refused connection). */
final class TransportException extends \RuntimeException
{
}
