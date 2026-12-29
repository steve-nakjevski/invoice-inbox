namespace InvoiceInbox.Api.Data;

public enum InvoiceStatus { Processing, NeedsReview, Approved, Rejected, Failed }

public enum InvoiceSource { Upload, Email }

public sealed class Invoice
{
    public Guid Id { get; set; }

    public InvoiceStatus Status { get; set; }

    public InvoiceSource Source { get; set; }

    /// <summary>The name the sender gave the file, cleaned. It is only ever shown, never used as a path.</summary>
    public string OriginalFileName { get; set; } = "";

    /// <summary>The name of the file in the file store.</summary>
    public string StoredFileName { get; set; } = "";

    public long FileSizeBytes { get; set; }

    public string? SupplierName { get; set; }

    /// <summary>The supplier name as it is compared with other invoices.</summary>
    public string? SupplierKey { get; set; }

    public string? InvoiceNumber { get; set; }

    /// <summary>The invoice number as it is compared with other invoices.</summary>
    public string? InvoiceNumberKey { get; set; }

    public DateOnly? InvoiceDate { get; set; }

    public DateOnly? DueDate { get; set; }

    public string? Currency { get; set; }

    public decimal? Subtotal { get; set; }

    public decimal? Tax { get; set; }

    public decimal? Total { get; set; }

    public List<InvoiceLine> Lines { get; set; } = [];

    /// <summary>Set only while the status is failed.</summary>
    public string? FailureReason { get; set; }

    public bool EnteredByHand { get; set; }

    /// <summary>UTC, like the other times.</summary>
    public DateTime CreatedAt { get; set; }

    public DateTime ProcessingStartedAt { get; set; }

    public DateTime UpdatedAt { get; set; }

    public DateTime? DecidedAt { get; set; }

    /// <summary>Changes with every save, so that a save from an outdated copy fails.</summary>
    public uint Version { get; set; }
}
