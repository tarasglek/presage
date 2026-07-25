# Single Attachment Delivery Design

Signal iOS renders only the first nonvisual attachment in a message. The bridge will therefore drain the attachment outbox one file at a time, in stable filename order.

Each successful send deletes only its own file. On the first failed send, draining stops and leaves that file plus all later files for retry. This removes batch success ambiguity and avoids MIME-specific grouping logic.

Tests cover separate ordered sends, successful deletion, and preservation after partial failure.
