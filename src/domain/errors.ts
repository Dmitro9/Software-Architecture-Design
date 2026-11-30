export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainError";
  }
}

export class InvalidValueError extends DomainError {
  constructor(message: string) {
    super(message);
    this.name = "InvalidValueError";
  }
}

export class InvariantViolationError extends DomainError {
  constructor(message: string) {
    super(message);
    this.name = "InvariantViolationError";
  }
}

export class InvalidStateTransitionError extends DomainError {
  constructor(message: string) {
    super(message);
    this.name = "InvalidStateTransitionError";
  }
}